import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { challenges, factors } from "../db/totp-schema.js";
import { recordSystemAudit } from "./system-audit.js";
import { encryptionKey } from "./totp-crypto.js";
import type { AuthDatabase } from "../db/session-write.js";

// Mantenimiento sin procesos de aplicación activos. La clave nunca se pasa por argv.
export async function rotate(db: AuthDatabase) {
  const current = encryptionKey(process.env);
  const next = encryptionKey({
    ...process.env,
    AUTH_TOTP_ENCRYPTION_KEY: process.env.AUTH_TOTP_NEXT_KEY ?? "",
  });
  if (next.id === current.id) throw Error();
  await db.transaction(async (tx) => {
    await tx.delete(challenges);
    for (const row of await tx.select().from(factors)) {
      if (row.keyId !== current.id) throw Error();
      const { userId, version } = row;
      const sealed =
        row.sealed === null
          ? null
          : next.seal(userId, version, current.open(userId, version, row.sealed));
      await tx.update(factors).set({ sealed, keyId: next.id }).where(eq(factors.userId, userId));
    }
    await recordSystemAudit(tx, {
      actorId: null,
      event: "totp_key_rotated",
      requestId: randomUUID(),
    });
  });
}
try {
  // @@INSERT:administrator@@
  console.log("Rotación completada. Activa la nueva clave antes de reiniciar.");
} catch {
  console.error("No se pudo rotar la clave TOTP. Comprueba las claves y los permisos.");
  process.exitCode = 1;
}
