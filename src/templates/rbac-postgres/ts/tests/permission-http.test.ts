import { URL } from "node:url";
import { expect, it } from "vitest";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import * as schema from "../src/db/schema.js";
import { checkPermissionHttp } from "./permission-http-contract.js";

// BD desechable independiente del contrato de persistencia.
const url = process.env.BRIXA_TEST_RBAC_HTTP_POSTGRES_URL;
const password = process.env.BRIXA_TEST_RBAC_APP_PASSWORD;
it.runIf(Boolean(url && password))(
  "RBAC HTTP PostgreSQL con app_exec",
  async () => {
    const runtime = new URL(url!);
    runtime.username = "app_exec";
    runtime.password = password!;
    const owner = new pg.Pool({ connectionString: url });
    const app = new pg.Pool({ connectionString: runtime.href });
    const closed = new pg.Pool({ connectionString: runtime.href });
    await closed.end();
    try {
      expect(
        (await owner.query("SELECT current_user AS name, to_regclass('public.users') AS existing"))
          .rows[0],
      ).toEqual({ name: "table_owner", existing: null });
      const database = drizzle(owner, { schema });
      await migrate(database, { migrationsFolder: "drizzle" });
      const reader = drizzle(app, { schema });
      await checkPermissionHttp(database, reader, reader, drizzle(closed, { schema }));
    } finally {
      await Promise.all([app.end(), owner.end()]);
    }
  },
  20000,
);
