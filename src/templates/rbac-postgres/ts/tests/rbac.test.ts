import { checkGovernance } from "./governance-contract.js";
import { checkRoleCreation } from "./role-creation-contract.js";
import { readFile } from "node:fs/promises";
import { URL } from "node:url";
import { setTimeout } from "node:timers/promises";
import { expect, it, vi } from "vitest";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import * as schema from "../src/db/schema.js";
import { checkBootstrap, checkChanges, checkUnavailable } from "./rbac-contract.js";
import { synchronizeCatalog } from "../src/rbac/authority.js";

async function waitForLock(blocker: pg.PoolClient, waiter: number) {
  const deadline = Date.now() + 4000;
  while (
    !(await blocker.query("SELECT pg_backend_pid()=ANY(pg_blocking_pids($1)) AS blocked", [waiter]))
      .rows[0].blocked
  ) {
    if (Date.now() > deadline) throw new Error("No se observó espera de bloqueo");
    await setTimeout(10);
  }
}

// BD desechable vacía aprovisionada para table_owner, nunca DATABASE_URL.
const url = process.env.BRIXA_TEST_RBAC_POSTGRES_URL;
it.runIf(Boolean(url))(
  "RBAC PostgreSQL: bloqueo real, relectura y rollback",
  async () => {
    const config = {
      connectionString: url,
      max: 1,
      statement_timeout: 8000,
      connectionTimeoutMillis: 4000,
    };
    const a = new pg.Pool(config),
      b = new pg.Pool(config);
    const second = drizzle(b, { schema });
    try {
      const identity = await a.query(
        "SELECT current_user AS name, to_regclass('public.users') AS existing",
      );
      expect(identity.rows[0]).toEqual({ name: "table_owner", existing: null });
      const first = drizzle(a, { schema });
      await migrate(first, { migrationsFolder: "drizzle" });
      await migrate(second, { migrationsFolder: "drizzle" });
      const journal = JSON.parse(await readFile("drizzle/meta/_journal.json", "utf8")) as {
        entries: { when: number }[];
      };
      const applied = await a.query(
        "SELECT created_at FROM drizzle.__drizzle_migrations ORDER BY id",
      );
      expect(applied.rows.map((row) => Number(row.created_at))).toEqual(
        journal.entries.map((entry) => entry.when),
      );
      expect(
        (
          await a.query(
            "SELECT bool_and(has_table_privilege('app_exec',oid,'SELECT') AND NOT has_table_privilege('app_exec',oid,'INSERT,UPDATE,TRUNCATE') AND has_table_privilege('app_exec',oid,'DELETE')=(relname <> 'rbac_permissions')) AS ok FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r' AND relname LIKE 'rbac_%'",
          )
        ).rows[0].ok,
      ).toBe(true);
      // Misma base desechable. Nunca conectar con la URL de ejecución del entorno.
      const password = process.env.BRIXA_TEST_RBAC_APP_PASSWORD;
      const runtime = password && url ? new URL(url) : undefined;
      if (runtime && password) {
        runtime.username = "app_exec";
        runtime.password = password;
        vi.stubEnv("DATABASE_URL", runtime.href);
        try {
          const { pool } = await import("../src/db/client.js");
          try {
            const { checkAuthPrivileges } = await import("../src/db/check-auth-privileges.js");
            await checkAuthPrivileges();
            await a.query(
              "CREATE VIEW test_roles AS SELECT * FROM rbac_roles; GRANT INSERT ON test_roles TO app_exec",
            );
            await expect(checkAuthPrivileges()).rejects.toThrow("test_roles");
            await a.query("DROP VIEW test_roles");
            await a.query("GRANT INSERT(is_principal) ON rbac_roles TO app_exec");
            await expect(checkAuthPrivileges()).rejects.toThrow("incompatibles");
            await a.query("REVOKE INSERT(is_principal) ON rbac_roles FROM app_exec");
            await a.query(
              "CREATE FUNCTION test_protected() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN RETURN NEW; END; $$; CREATE TRIGGER test_protected BEFORE INSERT ON rbac_roles FOR EACH ROW EXECUTE FUNCTION test_protected()",
            );
            await expect(checkAuthPrivileges()).rejects.toThrow("test_protected");
            await a.query(
              "DROP TRIGGER test_protected ON rbac_roles; CREATE TRIGGER test_protected BEFORE DELETE ON rbac_scope_permissions FOR EACH ROW EXECUTE FUNCTION test_protected()",
            );
            await expect(checkAuthPrivileges()).rejects.toThrow("test_protected");
            await a.query(
              "GRANT UPDATE(role_id) ON rbac_user_roles TO app_exec; DROP TRIGGER test_protected ON rbac_scope_permissions; DROP FUNCTION test_protected()",
            );
            await expect(checkAuthPrivileges()).rejects.toThrow("incompatibles");
            await a.query("REVOKE UPDATE(role_id) ON rbac_user_roles FROM app_exec");
            await checkAuthPrivileges();
          } finally {
            await pool.end();
          }
        } finally {
          vi.unstubAllEnvs();
        }
      }
      await a.query(
        "CREATE FUNCTION public.test_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test'; END; $$",
      );
      const failure = async (stage: "role" | "audit" | "none" | "retire") => {
        if (stage === "none") {
          await a.query(
            "DROP TRIGGER IF EXISTS test_failure ON rbac_user_roles; DROP TRIGGER IF EXISTS test_failure ON audit_log_system",
          );
          return;
        }
        const target =
          stage === "role"
            ? "rbac_user_roles FOR EACH ROW"
            : "audit_log_system FOR EACH ROW WHEN (NEW.event='" +
              (stage === "audit" ? "bootstrap" : "permission_retired") +
              "')";
        await a.query(
          "CREATE TRIGGER test_failure BEFORE INSERT ON " +
            target +
            " EXECUTE FUNCTION public.test_failure()",
        );
      };
      await checkBootstrap(first, second, failure);
      const waiter = (await b.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
      const blocker = await a.connect();
      try {
        await blocker.query("BEGIN");
        await blocker.query(
          "UPDATE users SET status='disabled' WHERE id=(SELECT user_id FROM initial_administrator)",
        );
        const waiting = expect(synchronizeCatalog(second)).rejects.toThrow("incompatible");
        await waitForLock(blocker, waiter);
        await blocker.query("COMMIT");
        await waiting;
      } finally {
        await blocker.query("ROLLBACK");
        blocker.release();
      }
      await a.query(
        "UPDATE users SET status='active' WHERE id=(SELECT user_id FROM initial_administrator)",
      );
      if (runtime) {
        const primary = new pg.Pool({ ...config, connectionString: runtime.href });
        const peer = new pg.Pool({ ...config, connectionString: runtime.href });
        try {
          for (const statement of [
            "INSERT INTO rbac_roles(id,name,is_principal) VALUES(gen_random_uuid(),'Principal falso',true)",
            "UPDATE rbac_roles SET is_principal=false",
            "UPDATE rbac_roles SET id=gen_random_uuid()",
            "INSERT INTO rbac_user_roles(user_id,role_id,is_principal) VALUES(gen_random_uuid(),gen_random_uuid(),true)",
            "DELETE FROM rbac_permissions",
            "UPDATE rbac_admin_scopes SET admin_role_id=gen_random_uuid()",
            "UPDATE rbac_permissions SET active=false",
            "UPDATE initial_administrator SET singleton='initial'",
            "DELETE FROM audit_log_system",
            "UPDATE audit_log_system SET event='logout'",
          ])
            await expect(primary.query(statement)).rejects.toMatchObject({ code: "42501" });
          await checkRoleCreation(
            first,
            drizzle(primary, { schema }),
            drizzle(peer, { schema }),
            async (stage) => {
              if (stage === "none") {
                await a.query(
                  "DROP TRIGGER IF EXISTS fail_creation ON rbac_roles; DROP TRIGGER IF EXISTS fail_creation ON audit_log_system",
                );
                return;
              }
              const table = stage === "insert" ? "rbac_roles" : "audit_log_system";
              await a.query(
                "CREATE TRIGGER fail_creation BEFORE INSERT ON " +
                  table +
                  " FOR EACH ROW EXECUTE FUNCTION public.test_failure()",
              );
            },
            async (run, change) => {
              const pid = (await primary.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
              const holder = await a.connect();
              try {
                await holder.query("BEGIN");
                await holder.query(
                  "SELECT id FROM users WHERE id=(SELECT user_id FROM initial_administrator) FOR NO KEY UPDATE",
                );
                const waiting = expect(run()).rejects.toThrow(
                  change === "permission" ? "FORBIDDEN" : "INVALID_SESSION",
                );
                await waitForLock(holder, pid);
                await holder.query(
                  change === "permission"
                    ? "DELETE FROM rbac_role_permissions WHERE permission_id='roles.create'"
                    : "UPDATE sessions SET revoked_at=now() WHERE user_id=(SELECT user_id FROM initial_administrator)",
                );
                await holder.query("COMMIT");
                await waiting;
                if (change === "permission")
                  await holder.query(
                    "INSERT INTO rbac_role_permissions SELECT id,'roles.create' FROM rbac_roles WHERE is_principal",
                  );
              } finally {
                await holder.query("ROLLBACK");
                holder.release();
              }
            },
          );
          const issuer = (await a.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
          const assigning = (await primary.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
          await checkGovernance(
            first,
            drizzle(primary, { schema }),
            drizzle(peer, { schema }),
            async () => {
              const deadline = Date.now() + 4000;
              while (
                !(
                  await b.query("SELECT $1::int=ANY(pg_blocking_pids($2)) AS blocked", [
                    issuer,
                    assigning,
                  ])
                ).rows[0].blocked
              ) {
                if (Date.now() > deadline) throw new Error("La asignación no esperó a la emisión");
                await setTimeout(10);
              }
            },
            async (stage) => {
              if (stage === "none") {
                await a.query(
                  "DROP TRIGGER IF EXISTS fail_governance ON users; DROP TRIGGER IF EXISTS fail_governance ON activation_tokens; DROP TRIGGER IF EXISTS fail_governance ON sessions; DROP TRIGGER IF EXISTS fail_governance ON audit_log_system; DROP TRIGGER IF EXISTS fail_governance ON rbac_user_roles",
                );
                return;
              }
              const operation = {
                status: "UPDATE ON users",
                audit: "INSERT ON audit_log_system",
                revoke: "UPDATE ON sessions",
                insert: "INSERT ON rbac_user_roles",
                token: "INSERT ON activation_tokens",
                close: "UPDATE ON activation_tokens",
              }[stage];
              await a.query(
                "CREATE TRIGGER fail_governance BEFORE " +
                  operation +
                  " FOR EACH ROW EXECUTE FUNCTION public.test_failure()",
              );
            },
          );
        } finally {
          await Promise.all([primary.end(), peer.end()]);
        }
      }
      await checkChanges(first, (enabled) => failure(enabled ? "retire" : "none"));
    } finally {
      await Promise.all([a.end(), b.end()]);
    }
    await checkUnavailable(second);
  },
  30000,
);
