import { openSqlite } from "../src/db/sqlite-files.js";
import { authDatabase } from "../src/db/activation-write.js";
import { migrateFixture, executeSql } from "./sqlite-fixture.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "vitest";
import { sqliteActivationDatabase } from "../src/db/activation-write.js";
import { checkPasswordChange } from "./change-password-contract.js";

it("cambia la contraseña de forma atómica en SQLite en archivo", async () => {
  const dir = await mkdtemp(join(tmpdir(), "brixa-password-sqlite-"));
  const url = "file:" + join(dir, "auth.db");
  const client = openSqlite({ url });
  const second = openSqlite({ url });
  try {
    const database = authDatabase(client);
    await migrateFixture(client, { migrationsFolder: "drizzle" });
    // @@INSERT:prepare@@
    await checkPasswordChange(
      database,
      database,
      authDatabase(second),
      sqliteActivationDatabase({ url }),
      sqliteActivationDatabase({ url }),
      (open, gate) => () => {
        const { database: connection, close } = open();
        return { database: gate(connection), close };
      },
      (enabled, event = "password_changed") =>
        executeSql(
          client,
          enabled
            ? `CREATE TRIGGER reject_password_change BEFORE INSERT ON audit_log_system WHEN NEW.event='${event}' BEGIN SELECT RAISE(ABORT, 'fixture'); END`
            : "DROP TRIGGER reject_password_change",
        ),
    );
  } finally {
    second.close();
    client.close();
    await rm(dir, { recursive: true, force: true });
  }
}, 15_000);
