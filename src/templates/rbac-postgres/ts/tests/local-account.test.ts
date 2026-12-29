import { setTimeout } from "node:timers/promises";
import { URL } from "node:url";
import pg from "pg";
import { expect, it } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import * as schema from "../src/db/schema.js";
import { checkLocalAccounts } from "./local-account-contract.js";

const url = process.env.BRIXA_TEST_LOCAL_ACCOUNT_POSTGRES_URL;
const password = process.env.BRIXA_TEST_RBAC_APP_PASSWORD;
it.runIf(Boolean(url && password))(
  "Recuperación y correo locales PostgreSQL con bloqueo real",
  async () => {
    const runtime = new URL(url!);
    runtime.username = "app_exec";
    runtime.password = password!;
    const config = { connectionString: url, max: 1, statement_timeout: 8000 };
    const a = new pg.Pool(config),
      b = new pg.Pool(config),
      app = new pg.Pool({ connectionString: runtime.href });
    try {
      expect(
        (await a.query("SELECT current_user AS name,to_regclass('public.users') AS existing"))
          .rows[0],
      ).toEqual({ name: "table_owner", existing: null });
      const db = drizzle(a, { schema }),
        writer = drizzle(app, { schema });
      let target = "";
      await checkLocalAccounts(
        db,
        drizzle(b, { schema }),
        writer,
        writer,
        (gate) => gate(writer),
        async (migrationsFolder) => migrate(db, { migrationsFolder }),
        async () => {
          await a.query(
            "INSERT INTO audit_log_system(id,event,request_id,created_at) VALUES(gen_random_uuid(),'logout','prior',now())",
          );
        },
        async (table) => {
          if (table) {
            target = table;
            await a.query(
              "CREATE FUNCTION reject_local() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture'; END; $$; CREATE TRIGGER reject_local BEFORE " +
                (table === "audit_log_system" ? "INSERT" : "UPDATE") +
                " ON " +
                table +
                " FOR EACH ROW EXECUTE FUNCTION reject_local()",
            );
          } else
            await a.query(
              "DROP TRIGGER reject_local ON " + target + "; DROP FUNCTION reject_local()",
            );
        },
        async (run, id) => {
          const pid = (await b.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
          await a.query(
            "BEGIN; SELECT id FROM users WHERE id=(SELECT user_id FROM initial_administrator) FOR NO KEY UPDATE",
          );
          const result = run();
          try {
            const deadline = Date.now() + 4000;
            while (
              !(
                await a.query("SELECT pg_backend_pid()=ANY(pg_blocking_pids($1)) AS waiting", [pid])
              ).rows[0].waiting
            ) {
              if (Date.now() > deadline) throw new Error("Falta espera institucional");
              await setTimeout(10);
            }
            await a.query("UPDATE users SET status='disabled' WHERE id=$1", [id]);
            await a.query("COMMIT");
          } finally {
            await a.query("ROLLBACK");
          }
          expect(await result).toBe(false);
        },
      );
    } finally {
      await Promise.all([a.end(), b.end(), app.end()]);
    }
  },
  30000,
);
