import { randomUUID } from "node:crypto";
import { readConsoleCredentials } from "./bootstrap-console.js";
import { updateLocalAccount } from "./recover-admin.js";
import type { AuthDatabase } from "../db/session-write.js";

export async function runLocalAccountConsole(
  withAdministrator: (apply: (db: AuthDatabase) => Promise<boolean>) => Promise<boolean>,
) {
  const mode = process.argv[2];
  if (
    process.argv.length !== 3 ||
    (mode !== "password" && mode !== "email") ||
    !process.stdin.isTTY ||
    !process.stdout.isTTY
  ) {
    process.stderr.write("Ejecuta el comando en una terminal interactiva y sin argumentos.\n");
    return 1;
  }
  const password = mode === "password";
  try {
    const answers = await readConsoleCredentials(
      undefined,
      password
        ? ["Correo actual", "Contraseña", "Confirma la contraseña"]
        : ["Correo actual", "Nuevo correo", "Confirma el nuevo correo"],
    );
    if (!answers) {
      process.stderr.write("Operación cancelada.\n");
      return 130;
    }
    const [current, value, confirmation] = answers;
    if (value !== confirmation) {
      process.stderr.write("Los valores no coinciden.\n");
      return 1;
    }
    const change = password ? { password: value } : { email: value };
    if (await withAdministrator((db) => updateLocalAccount(db, current, change, randomUUID()))) {
      process.stdout.write("Operación completada.\n");
      return 0;
    }
  } catch {
    // No exponer parámetros de conexión, credenciales ni errores del driver.
  }
  process.stderr.write("No se pudo completar la operación local.\n");
  return 1;
}

// @@INSERT:administrator@@
