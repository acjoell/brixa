import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  mkdtempSync,
  mkdirSync,
  statSync,
  chmodSync,
  rmSync,
  writeFileSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL, URL } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";
import { openSqlite } from "../src/db/sqlite-files.js";

const posix = process.platform !== "win32";
let root: string;
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "brixa-sqlite-files-"));
});
afterEach(() => {
  rmSync(root, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
});

const mode = (filename: string) => statSync(filename).mode & 0o777;

it("abre una ruta codificada y conserva la base al volver a abrirla", async () => {
  const dir = path.join(root, "datos nuevos");
  if (!posix) mkdirSync(dir); // Directorio preparado externamente, como exige el flujo manual.
  const file = path.join(dir, "mi base.db");
  const config = { url: pathToFileURL(file).href, concurrency: 1 };
  const first = openSqlite(config);
  try {
    await first.execute("CREATE TABLE prueba (id INTEGER)");
    await first.execute("INSERT INTO prueba VALUES (1)");
  } finally {
    first.close();
  }
  const again = openSqlite(config);
  try {
    expect((await again.execute("SELECT id FROM prueba")).rows[0]?.id).toBe(1);
    if (posix) {
      expect(mode(dir)).toBe(0o700);
      expect(mode(file)).toBe(0o600);
    }
  } finally {
    again.close();
  }
});

it("mantiene SQLite en memoria fuera de la preparación de archivos", async () => {
  const memory = openSqlite({ url: "file::memory:?cache=shared" });
  try {
    expect((await memory.execute("SELECT 1 AS ok")).rows[0]?.ok).toBe(1);
  } finally {
    memory.close();
  }
});

it.each(["-wal", "-shm", "-journal"])(
  "rechaza un auxiliar %s que no es un archivo regular",
  (suffix) => {
    const file = path.join(root, "app.db");
    mkdirSync(file + suffix);
    expect(() => openSqlite({ url: pathToFileURL(file).href })).toThrow("archivo regular");
  },
);

if (posix) {
  it("rechaza enlaces en el archivo y conserva el destino", () => {
    const file = path.join(root, "app.db");
    const real = path.join(root, "real.db");
    writeFileSync(real, "original", { mode: 0o600 });
    symlinkSync(real, file);
    expect(() => openSqlite({ url: pathToFileURL(file).href })).toThrow("sin enlaces");
    expect(statSync(real).size).toBe(8);
  });
}

if (posix) {
  it("rechaza un directorio modificable por otros sin cambiar su modo", () => {
    const dir = path.join(root, "compartido");
    mkdirSync(dir);
    chmodSync(dir, 0o777);
    expect(() => openSqlite({ url: pathToFileURL(path.join(dir, "app.db")).href })).toThrow(
      "escritura",
    );
    expect(mode(dir)).toBe(0o777);
  });
}

if (!posix) {
  it("solicita preparar la ACL antes de crear una base en un directorio ausente", () => {
    const file = path.join(root, "sin-preparar", "app.db");
    expect(() => openSqlite({ url: pathToFileURL(file).href })).toThrow("ACL");
  });
}

it("rechaza una URI SQLite anidada antes de abrir un destino distinto", () => {
  expect(() => openSqlite({ url: "file:file%3Aotro.db" })).toThrow("archivo válido");
});

if (posix) {
  it("protege los auxiliares reales de WAL y journal con umask permisiva", async () => {
    const oldMask = process.umask(0);
    try {
      for (const [journalMode, suffixes] of [
        ["WAL", ["-wal", "-shm"]],
        ["DELETE", ["-journal"]],
      ] as const) {
        const file = path.join(root, journalMode, "app.db");
        const client = openSqlite({ url: pathToFileURL(file).href, concurrency: 1 });
        try {
          await client.execute("PRAGMA journal_mode=" + journalMode);
          await client.execute("CREATE TABLE prueba (id INTEGER)");
          const tx = await client.transaction("write");
          try {
            await tx.execute("INSERT INTO prueba VALUES (1)");
            expect(mode(path.dirname(file))).toBe(0o700);
            expect(mode(file)).toBe(0o600);
            for (const suffix of suffixes) expect(mode(file + suffix)).toBe(0o600);
          } finally {
            await tx.rollback();
          }
        } finally {
          client.close();
        }
      }
    } finally {
      process.umask(oldMask);
    }
  });
}

it("conserva el mismo archivo ante aperturas concurrentes de varios procesos", async () => {
  const dir = path.join(root, "concurrente");
  if (!posix) mkdirSync(dir);
  const file = path.join(dir, "app.db");
  const ts = import.meta.url.endsWith(".ts");
  const entry = new URL("../src/db/sqlite-files." + (ts ? "ts" : "js"), import.meta.url);
  const worker = `
    const { openSqlite } = await import(process.argv[1]);
    openSqlite({ url: process.argv[2] }).close();
  `;
  const args = [
    ...(ts ? ["--import", "tsx"] : []),
    "--input-type=module",
    "-e",
    worker,
    entry.href,
    pathToFileURL(file).href,
  ];
  await Promise.all(Array.from({ length: 4 }, () => promisify(execFile)(process.execPath, args)));
  expect(statSync(file).isFile()).toBe(true);
  if (posix) expect(mode(file)).toBe(0o600);
});
