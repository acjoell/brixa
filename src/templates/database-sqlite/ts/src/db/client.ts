import type { Client } from "@libsql/client";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import * as schema from "./schema.js";
import { openSqlite } from "./sqlite-files.js";

try {
  process.loadEnvFile();
} catch (err: unknown) {
  if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
    throw err;
  }
}

function getDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("Variable de entorno DATABASE_URL no configurada.");
  }
  if (url === ":memory:") {
    return url;
  }
  if (
    !url.startsWith("file:") &&
    !url.startsWith("libsql:") &&
    !url.startsWith("http:") &&
    !url.startsWith("https:")
  ) {
    throw new Error(
      "Variable de entorno DATABASE_URL inválida. Debe ser una URL de conexión válida para SQLite (ej. file:./data/app.db o :memory:).",
    );
  }
  return url;
}

export const client: Client = openSqlite({
  url: getDatabaseUrl(),
});

export const db: LibSQLDatabase<typeof schema> = drizzle(client, { schema });
