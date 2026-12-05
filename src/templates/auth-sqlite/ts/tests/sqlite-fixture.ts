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
