import { openSqlite } from "../src/db/sqlite-files.js";
import { authDatabase } from "../src/db/activation-write.js";
import { migrateFixture, executeSql } from "./sqlite-fixture.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "vitest";
import { checkBootstrap, checkBootstrapRace } from "./bootstrap-contract.js";

it.each(["transacción y rollback", "carrera de conexiones independientes"] as const)(
  "bootstrap SQLite: %s",
  async (scenario) => {
    const dir = await mkdtemp(join(tmpdir(), "brixa-bootstrap-"));
    const url = "file:" + join(dir, "auth.db");
    const first = openSqlite({ url });
    const second = openSqlite({ url });
    try {
      const database = authDatabase(first);
      await migrateFixture(first, { migrationsFolder: "drizzle" });
      // @@INSERT:prepare@@
      if (scenario === "transacción y rollback") {
        await checkBootstrap(database, (enabled) =>
          executeSql(
            first,
            enabled
              ? "CREATE TRIGGER bootstrap_test_failure BEFORE INSERT ON audit_log_system BEGIN SELECT RAISE(ABORT, 'bootstrap test'); END"
              : "DROP TRIGGER bootstrap_test_failure",
          ),
        );
      } else {
        await checkBootstrapRace(database, authDatabase(second), { serializeWrites: true });
      }
    } finally {
      first.close();
      second.close();
      await rm(dir, { recursive: true, force: true });
    }
  },
);
