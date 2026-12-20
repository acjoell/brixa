import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  mkdtempSync,
  mkdirSync,
  statSync,
  chmodSync,
  rmSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";
import { openSqlite } from "../src/db/sqlite-files.js";

const posix = process.platform !== "win32";
let root: string;
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "brixa-sqlite-files-"));
});
afterEach(() => {
  rmSync(root, { recursive: true });
});

const mode = (filename: string) => statSync(filename).mode & 0o777;

function runSqliteWorker(file: string, worker: string) {
  const ts = import.meta.url.endsWith(".ts");
  const entry = new URL("../src/db/sqlite-files." + (ts ? "ts" : "js"), import.meta.url);
  return promisify(execFile)(process.execPath, [
    ...(ts ? ["--import", "tsx"] : []),
    "--input-type=module",
    "-e",
    worker,
    entry.href,
    pathToFileURL(file).href,
  ]);
}

it("abre una ruta codificada y conserva la base al volver a abrirla", async () => {
  const dir = path.join(root, "datos nuevos");
  if (!posix) mkdirSync(dir); // Directorio preparado externamente, como exige el flujo manual.
  const file = path.join(dir, "mi base.db");
  const config = { url: pathToFileURL(file).href };
  const first = openSqlite(config);
  try {
    first.exec("CREATE TABLE prueba (id INTEGER); INSERT INTO prueba VALUES (1)");
  } finally {
    first.close();
  }
  const again = openSqlite(config);
  try {
    expect(again.prepare("SELECT id FROM prueba").get()).toEqual({ id: 1 });
  } finally {
    again.close();
  }
  expect(statSync(file).size).toBeGreaterThan(0);
  if (posix) {
    expect(mode(dir)).toBe(0o700);
    expect(mode(file)).toBe(0o600);
  }
});

it("aísla las conexiones privadas y rechaza memoria compartida sin crear archivos", async () => {
  const entry = new URL(
    "../src/db/sqlite-files." + (import.meta.url.endsWith(".ts") ? "ts" : "js"),
    import.meta.url,
  );
  await promisify(execFile)(
    process.execPath,
    [
      ...(import.meta.url.endsWith(".ts") ? ["--import", import.meta.resolve("tsx")] : []),
      "--input-type=module",
      "-e",
      `
      import assert from "node:assert/strict";
      const { openSqlite } = await import(process.argv[1]);
      const first = openSqlite({ url: ":memory:" });
      const second = openSqlite({ url: ":memory:" });
      try {
        first.exec("CREATE TABLE privada (id INTEGER)");
        assert.equal(first.prepare("SELECT count(*) AS n FROM privada").get().n, 0);
        assert.throws(() => second.prepare("SELECT * FROM privada"), /no such table/i);
      } finally {
        first.close();
        second.close();
      }
      for (const url of ["https://example.invalid/db", "http://example.invalid/db", "libsql://example.invalid/db"]) {
        assert.throws(() => openSqlite({ url }), /directorio privado/);
      }
      for (const url of ["file::memory:?cache=shared", "file:%3Amemory%3A?%63ache=sh%61red",
                         "file:nuevo/base?mode=memory&cache=shared", "file:nuevo/base?MODE=MEMORY"]) {
        assert.throws(() => openSqlite({ url }), /conexión privada/);
      }
      `,
      entry.href,
    ],
    { cwd: root },
  );
  expect(readdirSync(root)).toEqual([]);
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
        const client = openSqlite({ url: pathToFileURL(file).href });
        try {
          client.exec("PRAGMA journal_mode=" + journalMode);
          client.exec("CREATE TABLE prueba (id INTEGER)");
          client.exec("BEGIN IMMEDIATE");
          try {
            client.exec("INSERT INTO prueba VALUES (1)");
            expect(mode(path.dirname(file))).toBe(0o700);
            expect(mode(file)).toBe(0o600);
            for (const suffix of suffixes) expect(mode(file + suffix)).toBe(0o600);
          } finally {
            client.exec("ROLLBACK");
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
  const worker = `
    const { openSqlite } = await import(process.argv[1]);
    openSqlite({ url: process.argv[2] }).close();
  `;
  const results = await Promise.allSettled(
    Array.from({ length: 4 }, () => runSqliteWorker(file, worker)),
  );
  for (const result of results) if (result.status === "rejected") throw result.reason;
  expect(statSync(file).isFile()).toBe(true);
  if (posix) expect(mode(file)).toBe(0o600);
});

it("rechaza el espacio final antes de tocar el archivo vecino", () => {
  const file = path.join(root, "vecino");
  const open = () => openSqlite({ url: pathToFileURL(file + " ").href });
  expect(open).toThrow();
  expect(() => openSqlite({ url: pathToFileURL(file).href + " " })).toThrow();
  expect(readdirSync(root)).toEqual([]);
  writeFileSync(file, "original");
  expect(open).toThrow();
  expect(() => openSqlite({ url: pathToFileURL(file).href + " " })).toThrow();
  expect(readFileSync(file, "utf8")).toBe("original");
});

it("db:migrate exige persistencia antes de abrir y conserva el historial en archivo", async () => {
  const ts = import.meta.url.endsWith(".ts");
  const entry = fileURLToPath(new URL("../src/db/migrate." + (ts ? "ts" : "js"), import.meta.url));
  const migrate = (url: string) =>
    promisify(execFile)(
      process.execPath,
      [...(ts ? ["--import", import.meta.resolve("tsx")] : []), entry],
      { cwd: root, env: { ...process.env, DATABASE_URL: url } },
    );
  await expect(migrate(":memory:")).rejects.toMatchObject({
    code: 1,
    stdout: "",
    stderr: expect.stringContaining("file:./data/app.db"),
  });
  expect(readdirSync(root)).toEqual([]);
  const url = pathToFileURL(path.join(root, "app.db")).href;
  const folder = path.join(root, "drizzle");
  const journal = path.join(folder, "meta", "_journal.json");
  mkdirSync(path.dirname(journal), { recursive: true });
  const entries: { idx: number; when: number; tag: string; breakpoints: boolean }[] = [];
  // @@INSERT:history@@
  entries.push({
    idx: entries.length,
    when: (entries.at(-1)?.when ?? 0) + 1,
    tag: "0000_prueba",
    breakpoints: true,
  });
  writeFileSync(journal, JSON.stringify({ entries }));
  writeFileSync(path.join(folder, "0000_prueba.sql"), "CREATE TABLE prueba (id INTEGER)");
  await migrate(url);
  await migrate(url);
  const client = openSqlite({ url });
  try {
    expect(client.prepare("SELECT * FROM prueba").all()).toEqual([]);
    expect(client.prepare("SELECT count(*) AS n FROM __drizzle_migrations").get()).toEqual({
      n: entries.length,
    });
  } finally {
    client.close();
  }
});
