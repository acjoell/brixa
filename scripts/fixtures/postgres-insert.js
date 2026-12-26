// Ejecutar en la raíz de un backend PostgreSQL desechable, ya aprovisionado.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { URL } from "node:url";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { pgTable, text, uuid } from "drizzle-orm/pg-core";
import pg from "pg";

const url = process.env.BRIXA_TEST_INSERT_POSTGRES_URL;
assert(url && process.env.BRIXA_TEST_RBAC_APP_PASSWORD);
const runtime = new URL(url);
runtime.username = "app_exec";
runtime.password = process.env.BRIXA_TEST_RBAC_APP_PASSWORD;
const owner = new pg.Client({ connectionString: url });
const client = new pg.Client({ connectionString: runtime.href });
const items = pgTable("t030_items", {
  id: uuid("id").primaryKey(),
  name: text("name").notNull(),
  state: text("state").notNull().default("draft"),
});

try {
  await owner.connect();
  await client.connect();
  assert.deepEqual(
    (await owner.query("SELECT current_user, to_regclass('public.users') AS existing")).rows,
    [{ current_user: "table_owner", existing: null }],
  );
  assert.equal((await client.query("SELECT current_user")).rows[0].current_user, "app_exec");
  await owner.query(`CREATE TABLE public.t030_items (id uuid PRIMARY KEY, name text NOT NULL, state text NOT NULL DEFAULT 'draft');
    GRANT INSERT (id, name), SELECT (id) ON public.t030_items TO app_exec`);
  const db = drizzle(client);
  const id = randomUUID();
  const name = "Test ' item";
  const denied = async (query) =>
    assert.rejects(
      async () => query,
      (error) => (error.cause ?? error).code === "42501",
    );
  const insert = db.insert(items).values({ id, name });
  console.log(insert.toSQL().sql);
  await denied(insert);
  await denied(insert.returning({ id: items.id }));
  const statement = sql`INSERT INTO public.t030_items (id, name) VALUES (${id}, ${name})`;
  await denied(db.execute(sql`${statement} RETURNING state`));
  const result = await db.transaction((tx) => tx.execute(sql`${statement} RETURNING id`));
  assert.deepEqual(result.rows, [{ id }]);
  assert.deepEqual((await owner.query("SELECT * FROM public.t030_items")).rows, [
    { id, name, state: "draft" },
  ]);
} finally {
  await Promise.all([client.end(), owner.end()]);
}
