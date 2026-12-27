import { historicalBootstrap } from "./historical-bootstrap.js";
import assert from "node:assert/strict";
import { openSqlite } from "../src/db/sqlite-files.js";
import { authDatabase } from "../src/db/activation-write.js";
import { migrateFixture, executeSql, migrationCount } from "./sqlite-fixture.js";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "vitest";
import { sqliteActivationDatabase } from "../src/db/activation-write.js";
import { checkAdminRecovery } from "./admin-recovery-contract.js";

it("recupera al administrador y conserva la auditoría SQLite al migrar desde 0005", async () => {
  const directory = await mkdtemp(join(tmpdir(), "brixa-recovery-sqlite-"));
  const url = "file:" + join(directory, "auth.db");
  const first = openSqlite({ url });
  const second = openSqlite({ url });
  try {
    for (const client of [first, second]) await executeSql(client, "PRAGMA foreign_keys=ON");
    const owner = authDatabase(first);
    const other = authDatabase(second);
    const old = join(directory, "drizzle");
    await cp("drizzle", old, { recursive: true });
    const path = join(old, "meta", "_journal.json");
    const journal = JSON.parse(await readFile(path, "utf8"));
    journal.entries = journal.entries.slice(0, 6);
    await writeFile(path, JSON.stringify(journal));
    await migrateFixture(first, { migrationsFolder: old });
    const history = () =>
      executeSql(first, "SELECT * FROM __drizzle_migrations ORDER BY created_at");
    const priorHistory = (await history()).rows;
    assert.equal(priorHistory.length, 6);
    const writer = sqliteActivationDatabase({ url });
    await checkAdminRecovery(
      owner,
      other,
      other,
      writer,
      (gate) => () => {
        const { database, close } = writer();
        return { database: gate(database), close };
      },
      async () => {
        await migrateFixture(first, { migrationsFolder: "drizzle" });
        const migrated = (await history()).rows;
        assert.equal(migrated.length, await migrationCount());
        assert.deepEqual(migrated.slice(0, 6), priorHistory);
        await migrateFixture(first, { migrationsFolder: "drizzle" });
        assert.deepEqual((await history()).rows, migrated);
        const objects = (
          await executeSql(
            first,
            "SELECT name, sql FROM sqlite_schema WHERE tbl_name='audit_log_system' ORDER BY name",
          )
        ).rows;
        assert.match(
          String(objects.find(({ name }) => name === "audit_log_system")?.sql),
          /WITHOUT ROWID/i,
        );
        for (const trigger of ["no_update", "no_delete", "no_replace"])
          assert(objects.some(({ name }) => name === "audit_system_" + trigger));
        for (const sql of [
          "UPDATE audit_log_system SET request_id='changed'",
          "DELETE FROM audit_log_system",
          "REPLACE INTO audit_log_system SELECT * FROM audit_log_system LIMIT 1",
        ])
          await assert.rejects(executeSql(first, sql), /append-only/);
      },
      (enabled) =>
        executeSql(
          first,
          enabled
            ? "CREATE TRIGGER reject_recovery BEFORE INSERT ON audit_log_system WHEN NEW.event='initial_admin_password_recovered' BEGIN SELECT RAISE(ABORT, 'fixture'); END"
            : "DROP TRIGGER reject_recovery",
        ),
      historicalBootstrap(first),
    );
  } finally {
    second.close();
    first.close();
    await rm(directory, { force: true, recursive: true });
  }
}, 15_000);
