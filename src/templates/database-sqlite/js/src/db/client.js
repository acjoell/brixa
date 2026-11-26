import { drizzle } from "drizzle-orm/libsql";
import * as schema from "./schema.js";
import { openSqlite } from "./sqlite-files.js";

try {
  process.loadEnvFile();
} catch (err) {
  if (err.code !== "ENOENT") {
    throw err;
  }
}

function getDatabaseUrl() {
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

export const client = openSqlite({
  url: getDatabaseUrl(),
});

export const db = drizzle(client, { schema });
