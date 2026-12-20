import { checkGovernance } from "./governance-contract.js";
import { setTimeout } from "node:timers/promises";
import { checkRoleCreation } from "./role-creation-contract.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { authDatabase, sqliteActivationDatabase } from "../src/db/activation-write.js";
import { openSqlite } from "../src/db/sqlite-files.js";
import { checkInstallation } from "../src/db/rbac-migrate.js";
import { synchronizeCatalog } from "../src/rbac/authority.js";
import { migrateFixture } from "./sqlite-fixture.js";
import { checkBootstrap, checkChanges, checkUnavailable } from "./rbac-contract.js";

// La misma base acumula contención real, gobierno, delegación y cambios de cuentas.
it("RBAC SQLite: migración, contención y cambios atómicos con conexiones independientes", async () => {
  const directory = await mkdtemp(join(tmpdir(), "brixa-rbac-"));
  const url = "file:" + join(directory, "auth.db");
  const a = openSqlite({ url });
  const b = openSqlite({ url });
  const second = authDatabase(b);
  try {
    checkInstallation(a);
    a.exec("BEGIN; CREATE TABLE users(id TEXT)");
    expect(() => checkInstallation(a)).toThrow("convertir");
    a.exec("ROLLBACK");
    await migrateFixture(a, { migrationsFolder: "drizzle" });
    checkInstallation(b);
    await migrateFixture(b, { migrationsFolder: "drizzle" });
    expect(a.pragma("foreign_keys", { simple: true })).toBe(1);
    const first = authDatabase(a);
    a.exec("BEGIN IMMEDIATE");
    await expect(synchronizeCatalog(second)).rejects.toMatchObject({ code: "SQLITE_BUSY" });
    a.exec("ROLLBACK");
    expect(b.prepare("SELECT * FROM rbac_permissions").all()).toEqual([]);
    const failure = async (stage: "role" | "audit" | "none" | "retire") => {
      if (stage === "none") a.exec("DROP TRIGGER test_failure");
      else {
        const target =
          stage === "role"
            ? "rbac_user_roles"
            : "audit_log_system WHEN NEW.event='" +
              (stage === "audit" ? "bootstrap" : "permission_retired") +
              "'";
        a.exec(
          "CREATE TRIGGER test_failure BEFORE INSERT ON " +
            target +
            " BEGIN SELECT RAISE(ABORT,'failure'); END",
        );
      }
    };
    await checkBootstrap(first, second, failure);
    await checkRoleCreation(
      first,
      sqliteActivationDatabase({ url }),
      sqliteActivationDatabase({ url }),
      async (stage) => {
        if (stage === "none") a.exec("DROP TRIGGER fail_creation");
        else
          a.exec(
            "CREATE TRIGGER fail_creation BEFORE INSERT ON " +
              (stage === "insert" ? "rbac_roles" : "audit_log_system") +
              " BEGIN SELECT RAISE(ABORT,'failure'); END",
          );
      },
      async (run, change) => {
        a.exec("BEGIN IMMEDIATE");
        try {
          if (change === "permission") await expect(run()).rejects.toThrow("ADMINISTRATION_FAILED");
          const waiting = expect(run()).rejects.toThrow(
            change === "permission" ? "FORBIDDEN" : "INVALID_SESSION",
          );
          await setTimeout(40);
          if (change === "permission")
            a.exec("DELETE FROM rbac_role_permissions WHERE permission_id='roles.create'");
          else
            a.prepare(
              "UPDATE sessions SET revoked_at=? WHERE user_id=(SELECT user_id FROM initial_administrator)",
            ).run(Date.now());
          a.exec("COMMIT");
          await waiting;
          if (change === "permission")
            a.exec(
              "INSERT INTO rbac_role_permissions SELECT id,'roles.create' FROM rbac_roles WHERE is_principal",
            );
        } finally {
          if (a.inTransaction) a.exec("ROLLBACK");
        }
      },
    );
    await checkGovernance(
      first,
      sqliteActivationDatabase({ url }),
      sqliteActivationDatabase({ url }),
      () => setTimeout(40),
      async (stage) => {
        if (stage === "none") a.exec("DROP TRIGGER fail_governance");
        else {
          const operation = {
            status: "UPDATE ON users",
            audit: "INSERT ON audit_log_system",
            revoke: "UPDATE ON sessions",
            insert: "INSERT ON rbac_user_roles",
            token: "INSERT ON activation_tokens",
            close: "UPDATE ON activation_tokens",
          }[stage];
          a.exec(
            "CREATE TRIGGER fail_governance BEFORE " +
              operation +
              " BEGIN SELECT RAISE(ABORT,'failure'); END",
          );
        }
      },
    );
    await checkChanges(first, (enabled) => failure(enabled ? "retire" : "none"));
  } finally {
    a.close();
    b.close();
    await rm(directory, { recursive: true, force: true });
  }
  await checkUnavailable(second);
}, 30_000);
