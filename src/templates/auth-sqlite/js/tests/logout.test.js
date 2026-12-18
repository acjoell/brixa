import { openSqlite } from "../src/db/sqlite-files.js";
import { authDatabase } from "../src/db/activation-write.js";
import { migrateFixture, executeSql } from "./sqlite-fixture.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "vitest";
import { sqliteActivationDatabase } from "../src/db/activation-write.js";
import { checkLogout } from "./logout-contract.js";

it("valida y cierra sesiones de login en SQLite en archivo", async () => {
  const dir = await mkdtemp(join(tmpdir(), "brixa-logout-sqlite-"));
  const url = "file:" + join(dir, "auth.db");
  const client = openSqlite({ url });
  const second = openSqlite({ url });
  try {
    const database = authDatabase(client);
    await migrateFixture(client, { migrationsFolder: "drizzle" });
    // @@INSERT:prepare@@
    await checkLogout(
      database,
      database,
      authDatabase(second),
      sqliteActivationDatabase({ url }),
      (enabled) =>
        executeSql(
          client,
          enabled
            ? "CREATE TRIGGER reject_logout BEFORE INSERT ON audit_log_system WHEN NEW.event='logout' BEGIN SELECT RAISE(ABORT, 'fixture'); END"
            : "DROP TRIGGER reject_logout",
        ),
    );
  } finally {
    second.close();
    client.close();
    await rm(dir, { recursive: true, force: true });
  }
}, 15_000);
