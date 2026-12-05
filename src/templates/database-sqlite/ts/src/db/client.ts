import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema.js";
import { openSqlite } from "./sqlite-files.js";

try {
  process.loadEnvFile();
} catch (err: unknown) {
  if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
    throw err;
  }
}

export const client = openSqlite({ url: process.env.DATABASE_URL });
export const db = drizzle(client, { schema });
