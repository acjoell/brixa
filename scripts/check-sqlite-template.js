// Composición pequeña para comprobar las regresiones CI-03/07 con los scripts del proyecto.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { generate } from "../src/generator/generate.ts";
import { command } from "./command.js";

const language = process.argv[2] ?? "ts";
assert(["ts", "js"].includes(language), "Usa ts o js.");
const temporary = await mkdtemp(path.join(tmpdir(), "brixa-plantilla-"));
const cwd = path.join(temporary, "backend");
try {
  const result = await generate({
    modality: "backend",
    database: "sqlite",
    language,
    ...(language === "ts" ? { auth: true, authTransport: "bearer" } : {}),
    outputDir: cwd,
  });
  assert(result.ok, "No se generó el backend SQLite.");
  const npm = (...args) => execFileSync(...command("npm", args), { cwd, stdio: "inherit" });
  npm("install", "--no-audit", "--no-fund");
  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const database = new Database(":memory:");
try {
  assert.equal(database.prepare("SELECT 1").pluck().get(), 1);
  const addons = Object.keys(require.cache).filter((file) =>
    file.endsWith(".node") && file.includes("better-sqlite3"),
  );
  assert.equal(addons.length, 1);
  console.log(process.version, process.platform, process.arch,
    require("better-sqlite3/package.json").version, addons[0]);
} finally {
  database.close();
}
assert.equal(database.open, false);
console.log("SQLite: apertura, SELECT 1 y cierre correctos.");`,
    ],
    { cwd, stdio: "inherit" },
  );
  if (language === "ts") npm("run", "build");
  const test = `tests/sqlite-files.test.${language}`;
  execFileSync(
    process.execPath,
    [
      "node_modules/prettier/bin/prettier.cjs",
      "--check",
      `src/db/sqlite-files.${language}`,
      test,
      ...(language === "ts" ? ["src/auth/bootstrap-console.ts"] : []),
    ],
    { cwd, stdio: "inherit" },
  );
  npm("test", "--", test, ...(language === "ts" ? ["tests/managed-activation.test.ts"] : []));
} finally {
  await rm(temporary, { recursive: true });
}
