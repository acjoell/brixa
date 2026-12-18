import { openSqlite } from "../src/db/sqlite-files.js";
import { authDatabase } from "../src/db/activation-write.js";
import { migrateFixture, executeSql } from "./sqlite-fixture.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "vitest";
import { sqliteActivationDatabase } from "../src/db/activation-write.js";
import { checkLogin, pauseLoginLookup } from "./login-contract.js";

it("login SQLite en archivo: credenciales, auditoría, rollback y concurrencia", async () => {
  const dir = await mkdtemp(join(tmpdir(), "brixa-login-sqlite-"));
  const url = "file:" + join(dir, "auth.db");
  const client = openSqlite({ url });
  const runtime = openSqlite({ url });
  try {
    const owner = authDatabase(client);
    await migrateFixture(client, { migrationsFolder: "drizzle" });
    // @@INSERT:prepare@@
    await checkLogin(
      owner,
      authDatabase(runtime),
      sqliteActivationDatabase({ url }),
      sqliteActivationDatabase({ url }),
      (open, pause) => () => {
        const { database, close } = open();
        return { database: pauseLoginLookup(database, pause), close };
      },
      (enabled, event = "login_succeeded") =>
        executeSql(
          client,
          enabled
            ? "CREATE TRIGGER reject_login BEFORE INSERT ON audit_log_system WHEN NEW.event='" +
                event +
                "' BEGIN SELECT RAISE(ABORT, 'fixture'); END"
            : "DROP TRIGGER reject_login",
        ),
    );
  } finally {
    runtime.close();
    client.close();
    await rm(dir, { recursive: true, force: true });
  }
}, 15_000);
