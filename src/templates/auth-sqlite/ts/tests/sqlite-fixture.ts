import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import type { openSqlite } from "../src/db/sqlite-files.js";

export async function migrateFixture(
  client: ReturnType<typeof openSqlite>,
  options: { migrationsFolder: string },
) {
  migrate(drizzle(client), options);
}

export async function executeSql(
  client: ReturnType<typeof openSqlite>,
  input: string | { sql: string; args: unknown[] },
) {
  const statement = client.prepare(typeof input === "string" ? input : input.sql);
  const args = typeof input === "string" ? [] : input.args;
  if (statement.reader) return { rows: statement.all(...args) as Record<string, unknown>[] };
  statement.run(...args);
  return { rows: [] };
}

// Las migraciones históricas solo conocen las cinco columnas originales.
export function historicalAudit(client: ReturnType<typeof openSqlite>) {
  return client
    .prepare("SELECT id,event,actor_id,request_id,created_at FROM audit_log_system ORDER BY id")
    .all() as { id: string }[];
}

export function seedHistoricalAudit(
  client: ReturnType<typeof openSqlite>,
  event: string,
  actorId: string | null,
  requestId: string,
) {
  client
    .prepare(
      "INSERT INTO audit_log_system(id,event,actor_id,request_id,created_at) VALUES(?,?,?,?,?)",
    )
    .run(randomUUID(), event, actorId, requestId, Date.now());
}

export async function migrationCount() {
  return JSON.parse(await readFile("drizzle/meta/_journal.json", "utf8")).entries.length;
}
