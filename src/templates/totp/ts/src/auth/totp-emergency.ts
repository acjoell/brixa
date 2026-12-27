import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { eq } from "drizzle-orm";
import { initialAdministrator, users } from "../db/schema.js";
import { factors, backups } from "../db/totp-schema.js";
import type { AuthDatabase } from "../db/session-write.js";
import { verifyPassword } from "./password-crypto.js";
import { recordSystemAudit } from "./system-audit.js";

// Solo se importa desde el comando privilegiado. No existe una acción de API equivalente.
export const emergency = process.argv.length === 3 && process.argv[2] === "--emergency-totp";
export async function confirmEmergency() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return false;
  const tty = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (
      (await tty.question(
        "Perderás el factor y los respaldos del principal. Deberás reinscribir TOTP. Escribe REINSCRIBIR para confirmar: ",
      )) === "REINSCRIBIR"
    );
  } finally {
    tty.close();
  }
}

export async function originalPassword(db: AuthDatabase, id: string, password: unknown) {
  const [row] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, id));
  if (
    !process.stdin.isTTY ||
    !process.stdout.isTTY ||
    !row?.hash ||
    typeof password !== "string" ||
    (await verifyPassword(password, row.hash))
  )
    throw Error("Se requiere una contraseña nueva.");
  return row.hash;
}

export async function requireReenrollment(
  tx: Pick<AuthDatabase, "select" | "update" | "insert" | "delete">,
  id: string,
  requestId: string,
) {
  const [principal] = await tx.select().from(initialAdministrator);
  if (principal?.userId !== id) throw Error("Solo se admite al principal.");
  const changed = await tx
    .update(factors)
    .set({ sealed: null, version: randomUUID(), lastStep: -1 })
    .where(eq(factors.userId, id))
    .returning({ id: factors.userId });
  if (!changed.length) throw Error("El principal no tiene MFA.");
  await tx.delete(backups).where(eq(backups.userId, id));
  await recordSystemAudit(tx, { actorId: null, requestId, event: "totp_emergency" });
}
