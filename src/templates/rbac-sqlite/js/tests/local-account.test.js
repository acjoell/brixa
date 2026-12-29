import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { expect, it } from "vitest";
import { authDatabase, sqliteActivationDatabase } from "../src/db/activation-write.js";
import { openSqlite } from "../src/db/sqlite-files.js";
import { migrateFixture, seedHistoricalAudit } from "./sqlite-fixture.js";
import { checkLocalAccounts } from "./local-account-contract.js";

it("Recuperación y correo locales sobre SQLite con contención", async () => {
  const directory = await mkdtemp(join(tmpdir(), "brixa-local-"));
  const url = "file:" + join(directory, "auth.db");
  const a = openSqlite({ url }),
    b = openSqlite({ url });
  const writer = sqliteActivationDatabase({ url });
  try {
    await checkLocalAccounts(
      authDatabase(a),
      authDatabase(b),
      authDatabase(a),
      writer,
      (gate) => () => {
        const { database, close } = writer();
        return { database: gate(database), close };
      },
      async (migrationsFolder) => migrateFixture(a, { migrationsFolder }),
      async () => seedHistoricalAudit(a, "logout", null, "prior"),
      async (table) => {
        a.exec(
          table
            ? "CREATE TRIGGER reject_local BEFORE " +
                (table === "audit_log_system" ? "INSERT" : "UPDATE") +
                " ON " +
                table +
                " BEGIN SELECT RAISE(ABORT,'fixture'); END"
            : "DROP TRIGGER reject_local",
        );
      },
      async (run, id) => {
        a.exec("BEGIN IMMEDIATE");
        try {
          await expect(run()).rejects.toThrow("ADMIN_RECOVERY_FAILED");
          const result = run();
          await setTimeout(40);
          a.prepare("UPDATE users SET status='disabled' WHERE id=?").run(id);
          a.exec("COMMIT");
          expect(await result).toBe(false);
        } finally {
          if (a.inTransaction) a.exec("ROLLBACK");
        }
      },
    );
  } finally {
    b.close();
    a.close();
    await rm(directory, { recursive: true, force: true });
  }
}, 30000);
