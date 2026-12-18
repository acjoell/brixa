import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";

export async function migrateFixture(client, options) {
  migrate(drizzle(client), options);
}

export async function executeSql(client, input) {
  const statement = client.prepare(typeof input === "string" ? input : input.sql);
  const args = typeof input === "string" ? [] : input.args;
  if (statement.reader) return { rows: statement.all(...args) };
  statement.run(...args);
  return { rows: [] };
}

// Las migraciones históricas solo conocen las cinco columnas originales.
export function historicalAudit(client) {
  return client
    .prepare("SELECT id,event,actor_id,request_id,created_at FROM audit_log_system ORDER BY id")
    .all();
}

export function seedHistoricalAudit(client, event, actorId, requestId) {
  client
    .prepare(
      "INSERT INTO audit_log_system(id,event,actor_id,request_id,created_at) VALUES(?,?,?,?,?)",
    )
    .run(randomUUID(), event, actorId, requestId, Date.now());
}

export async function migrationCount() {
  return JSON.parse(await readFile("drizzle/meta/_journal.json", "utf8")).entries.length;
}
