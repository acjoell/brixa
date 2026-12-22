#!/usr/bin/env node
/**
 * Brixa — ejecutor del CLI.
 *
 * Único archivo con process.exit. Invoca main() y sale con el código devuelto.
 */
import { readVersion } from "./banner.js";
import { main } from "./index.js";

if (process.argv[2] === "--version") {
  const version = readVersion();
  if (!version) throw new Error("No se pudo leer la versión de Brixa.");
  console.log(version);
  process.exit(0);
}

process.exit(await main());
