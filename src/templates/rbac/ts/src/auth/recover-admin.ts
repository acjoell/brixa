import { eq } from "drizzle-orm";
import { lockAccount } from "../db/activation-write.js";
import { lockAdministration } from "../db/rbac-lock.js";
import { initialAdministrator, users } from "../db/schema.js";
import type { AuthDatabase } from "../db/session-write.js";
import { checkCatalog } from "../rbac/state.js";
import { Argon2SaturatedError } from "./argon2-limiter.js";
import { emailSchema } from "./email.js";
import { hashPassword } from "./password-crypto.js";
import { acceptsNewPassword, parsePasswordPolicy } from "./password-policy.js";
import { revokeUserSessions } from "./sessions.js";
import { recordSystemAudit } from "./system-audit.js";

// @@INSERT:identityImport@@
// @@INSERT:emergencyImport@@
export class AdminRecoveryError extends Error {
  readonly code = "ADMIN_RECOVERY_FAILED";
  constructor() {
    super("ADMIN_RECOVERY_FAILED");
    this.name = "AdminRecoveryError";
  }
}

type Change = { password: unknown } | { email: unknown };

export function recoverInitialAdministrator(
  database: AuthDatabase,
  password: unknown,
  requestId: string,
) {
  return updateLocalAccount(database, null, { password }, requestId);
}

// null conserva el comando histórico, que solo puede recuperar al titular institucional.
export async function updateLocalAccount(
  database: AuthDatabase,
  currentEmail: string | null,
  change: Change,
  requestId: string,
): Promise<boolean> {
  try {
    const identifier = emailSchema.safeParse(currentEmail);
    if (currentEmail !== null && !identifier.success) return false;
    const [candidate] = await database
      .select({ id: users.id, email: users.canonicalIdentifier, status: users.status })
      .from(users)
      .where(
        identifier.success
          ? eq(users.canonicalIdentifier, identifier.data)
          : eq(
              users.id,
              database.select({ id: initialAdministrator.userId }).from(initialAdministrator),
            ),
      );
    if (candidate?.status !== "active") return false;

    let patch: { passwordHash: string } | { canonicalIdentifier: string };
    if ("password" in change) {
      if (!acceptsNewPassword(change.password, candidate.email, parsePasswordPolicy()))
        return false;
      patch = { passwordHash: await hashPassword(change.password) };
    } else {
      const next = emailSchema.safeParse(change.email);
      if (!next.success || currentEmail === null) return false;
      patch = { canonicalIdentifier: next.data };
    }

    // @@INSERT:oldPassword@@
    return await database.transaction(async (tx) => {
      await lockAdministration(tx);
      const [identity] = await tx.select().from(initialAdministrator);
      if (!identity) return false;
      const principal = identity.userId === candidate.id;
      const account = await lockAccount(tx, candidate.id);
      if (
        account?.status !== "active" ||
        !account.passwordHash ||
        account.canonicalIdentifier !== candidate.email ||
        (currentEmail === null && !principal)
      )
        return false;
      const emailChange = "canonicalIdentifier" in patch;
      const unchanged =
        "canonicalIdentifier" in patch && patch.canonicalIdentifier === candidate.email;
      // @@INSERT:requireReenrollment@@
      const timestamp = new Date();
      if (!unchanged) {
        const [updated] = await tx
          .update(users)
          .set({ ...patch, updatedAt: timestamp })
          .where(eq(users.id, candidate.id))
          .returning({ id: users.id });
        if (!updated) throw new AdminRecoveryError();
      }
      if ((await checkCatalog(tx))?.userId !== identity.userId) throw new AdminRecoveryError();
      if (unchanged) return true;
      // @@INSERT:identityRecovery@@
      await revokeUserSessions(tx, candidate.id, timestamp);
      await recordSystemAudit(tx, {
        event: emailChange
          ? "user_email_changed"
          : principal
            ? "initial_admin_password_recovered"
            : "user_password_recovered",
        actorId: null,
        targetUserId: candidate.id,
        requestId,
      });
      return true;
    });
  } catch (error) {
    if (error instanceof Argon2SaturatedError) throw error;
    throw new AdminRecoveryError();
  }
}
