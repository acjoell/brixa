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
