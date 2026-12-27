import { and, eq, gt, isNull, sql } from "drizzle-orm";
import {
  lockActivationToken,
  lockActivationUser,
  readActivation,
  withActivationWrite,
} from "../db/activation-write.js";
import type { ActivationDatabase } from "../db/activation-write.js";
import { activationTokens, users } from "../db/schema.js";
import { activationTokenDigest } from "./activation-token.js";
import { Argon2SaturatedError } from "./argon2-limiter.js";
import { hashPassword } from "./password-crypto.js";
import { acceptsNewPassword, parsePasswordPolicy, PasswordPolicyError } from "./password-policy.js";
import { recordSystemAudit, withSystemAudit } from "./system-audit.js";

export class AccountActivationError extends Error {
  readonly code = "ACTIVATION_FAILED";

  constructor() {
    super("ACTIVATION_FAILED");
    this.name = "AccountActivationError";
  }
}

async function readCandidate(database: ActivationDatabase, digest: string) {
  const [candidate] = await readActivation(database, (connection) =>
    connection
      .select({
        method: activationTokens.method,
        userId: activationTokens.userId,
        status: activationTokens.status,
        expiresAt: activationTokens.expiresAt,
        email: users.canonicalIdentifier,
        eligible:
          sql`${users.status} = 'pending_activation' AND ${users.passwordHash} IS NULL`.mapWith(
            Boolean,
          ),
      })
      .from(activationTokens)
      .innerJoin(users, eq(users.id, activationTokens.userId))
      .where(
        and(eq(activationTokens.purpose, "activation"), eq(activationTokens.tokenDigest, digest)),
      ),
  );
  return candidate;
}

export function createActivationValidationService(database: ActivationDatabase, clock = Date.now) {
  return async function validateActivation(token: unknown): Promise<boolean> {
    const digest = activationTokenDigest(token);
    if (digest === null) return false;
    try {
      const candidate = await readCandidate(database, digest);
      return (
        candidate?.status === "open" &&
        candidate.eligible &&
        clock() < candidate.expiresAt.getTime()
      );
    } catch {
      throw new AccountActivationError();
    }
  };
}

export function createAccountActivationService(
  database: ActivationDatabase,
  clock = Date.now,
  policy = parsePasswordPolicy(),
  allowLocal = true,
) {
  // requestId es correlación de confianza del llamador. Aún no existe sesión.
  return async function activateAccount(
    token: unknown,
    password: unknown,
    requestId: string,
  ): Promise<boolean> {
    const digest = activationTokenDigest(token);
    if (digest === null) return false;
    if (!allowLocal) return false;
    try {
      const candidate = await readCandidate(database, digest);
      if (candidate?.status !== "open" || !["password", "either"].includes(candidate.method))
        return false;

      let passwordHash: string | null = null;
      if (clock() < candidate.expiresAt.getTime()) {
        if (!candidate.eligible) return false;
        if (!acceptsNewPassword(password, candidate.email, policy)) throw new PasswordPolicyError();
        passwordHash = await hashPassword(password);
      }

      const audit = { actorId: null, requestId };
      const { userId } = candidate;
      return await withSystemAudit(
        { transaction: (mutate) => withActivationWrite(database, mutate) },
        audit,
        async (tx) => {
          // Mismo orden que revocación y regeneración en ④-B2.
          const status = await lockActivationUser(tx, userId);
          if (status === undefined) return false;
          const current = await lockActivationToken(tx, userId, digest);
          if (current?.status !== "open") return false;
          const now = new Date(clock());

          const open = and(
            eq(activationTokens.method, candidate.method),
            eq(activationTokens.purpose, "activation"),
            eq(activationTokens.tokenDigest, digest),
            eq(activationTokens.userId, userId),
            eq(activationTokens.status, "open"),
          );
          if (now >= current.expiresAt) {
            const [expired] = await tx
              .update(activationTokens)
              .set({ status: "expired", closedAt: now })
              .where(open)
              .returning({ digest: activationTokens.tokenDigest });
            if (!expired) throw new AccountActivationError();
            await recordSystemAudit(tx, { ...audit, event: "activation_token_expired" });
            // Confirmar el cierre y su evento aunque se rechace la activación.
            return false;
          }
          if (status !== "pending_activation" || passwordHash === null) return false;

          const [activated] = await tx
            .update(users)
            .set({ status: "active", passwordHash, updatedAt: now })
            .where(
              and(
                eq(users.id, userId),
                eq(users.status, "pending_activation"),
                isNull(users.passwordHash),
              ),
            )
            .returning({ id: users.id });
          if (!activated) return false;

          const [consumed] = await tx
            .update(activationTokens)
            .set({ status: "consumed", closedAt: now })
            .where(and(open, gt(activationTokens.expiresAt, now)))
            .returning({ digest: activationTokens.tokenDigest });
          if (!consumed) throw new AccountActivationError();

          await recordSystemAudit(tx, { ...audit, event: "account_activated" });
          await recordSystemAudit(tx, { ...audit, event: "activation_token_consumed" });
          return true;
        },
      );
    } catch (error) {
      if (error instanceof Argon2SaturatedError || error instanceof PasswordPolicyError)
        throw error;
      // Los errores del driver pueden contener parámetros de SQL, incluido el PHC.
      throw new AccountActivationError();
    }
  };
}
