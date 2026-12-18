import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openSqlite, requirePersistentSqliteUrl } from "./sqlite-files.js";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { redact } from "../redact.js";

try {
  process.loadEnvFile();
} catch (err: unknown) {
  if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
    throw err;
  }
}

async function runMigrations(): Promise<void> {
  const url = requirePersistentSqliteUrl(process.env.DATABASE_URL);
  const migrationsFolder = path.resolve(process.cwd(), "drizzle");
  if (!fs.existsSync(migrationsFolder)) {
    throw new Error(
      "No se encontró el directorio de migraciones (drizzle/). Define tablas en src/db/schema y ejecuta primero 'npm run db:generate'.",
    );
  }

  const entries = fs.readdirSync(migrationsFolder);
  const sqlFiles = entries.filter((file) => file.endsWith(".sql"));
  // @@INSERT:requireHistory@@
  if (sqlFiles.length === 0) {
    console.log("No hay migraciones para aplicar en el directorio drizzle/.");
    return;
  }

  const client = openSqlite({ url });
  try {
    const db = drizzle(client);
    console.log("Aplicando migraciones en la base de datos...");
    // @@INSERT:beforeMigrate@@
    await migrate(db, { migrationsFolder });
    // @@INSERT:afterMigrate@@
    console.log("Migraciones aplicadas con éxito.");
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    const cause =
      err instanceof Error && err.cause instanceof Error ? err.cause.message : undefined;
    const detail = cause ? `\n  Causa: ${cause}` : "";
    throw new Error(`Error al aplicar migraciones: ${msg}${detail}`, { cause: err });
  } finally {
    client.close();
  }
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);

if (isMain) {
  runMigrations().catch((err: unknown) => {
    const raw = err instanceof Error ? err.message : String(err);
    console.error("Error al ejecutar migraciones:", redact(raw));
    process.exitCode = 1;
  });
}
