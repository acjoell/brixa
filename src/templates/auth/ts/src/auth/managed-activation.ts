import { z } from "zod";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { lockActivationUser, withActivationWrite } from "../db/activation-write.js";
import type { ActivationDatabase } from "../db/activation-write.js";
import type { AuthDatabase } from "../db/session-write.js";
import { activationTokens, users } from "../db/schema.js";
import { parseActivationExpiryHours } from "./activation-config.js";
import { activationTokenDigest, generateActivationToken } from "./activation-token.js";
import { AdminDenialRateLimitedError, createAdminDenialBudget } from "./admin-denial-budget.js";
import { activationAuthority } from "./activation-authority.js";
import { emailSchema } from "./email.js";
import { recordSystemAudit, SystemAuditDenied } from "./system-audit.js";

// Contexto aportado por el llamador autenticado, separado de los datos del alta.
export type ActorContext = Readonly<{ userId: string; requestId: string }>;

type ActivationCode =
  | "INVALID_SESSION"
  | "FORBIDDEN"
  | "INVALID_INPUT"
  | "ACCOUNT_NOT_PENDING"
  | "MANAGED_ACTIVATION_FAILED";
type Write = Pick<AuthDatabase, "select" | "insert" | "update">;
type ManagedActor = ActorContext & { readonly sessionToken?: unknown };
type Action = "register" | "regenerate" | "revoke";
export type ActivationAuthority = {
  preflight?(
    database: ActivationDatabase,
    actorId: string,
    denials: ReturnType<typeof createAdminDenialBudget>,
  ): Promise<void>;
  authorize(
    tx: Write,
    actor: ManagedActor,
    action: Action,
    targetUserId: string | undefined,
    env: NodeJS.ProcessEnv,
  ): Promise<boolean | null>;
};
type ClosedStatus = "revoked" | "expired";

export class ManagedActivationError extends Error {
  constructor(readonly code: ActivationCode) {
    super(code);
    this.name = "ManagedActivationError";
  }
}

const userIdSchema = z
  .string()
  .length(36)
  .regex(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
const correlationSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9._:-]+$/);

export function confirmAdminDenial(
  database: ActivationDatabase,
  reservation: ReturnType<ReturnType<typeof createAdminDenialBudget>["reserve"]>,
  context: { actorId: string | null; requestId: string },
) {
  return reservation.confirm((exhausted) =>
    withActivationWrite(database, async (tx) => {
      await recordSystemAudit(tx, { ...context, event: "platform_admin_access_denied" });
      if (exhausted)
        await recordSystemAudit(tx, { ...context, event: "platform_admin_abuse_detected" });
    }),
  );
}

export function createManagedActivationService(
  database: ActivationDatabase,
  env = process.env,
  clock = Date.now,
  denials = createAdminDenialBudget(env),
  method: "password" | "external" | "either" = "password",
) {
  const expiryMs = parseActivationExpiryHours(env) * 3_600_000;

  async function write<T>(
    actor: ManagedActor,
    action: Action,
    targetUserId: string | undefined,
    operation: (tx: Write, audit: { actorId: string; requestId: string }) => Promise<T>,
  ): Promise<T> {
    try {
      const actorId = actor?.userId;
      const requestId = actor?.requestId;
      if (
        !userIdSchema.safeParse(actorId).success ||
        !correlationSchema.safeParse(requestId).success
      ) {
        throw new ManagedActivationError("INVALID_INPUT");
      }
      const identity = { userId: actorId, requestId, sessionToken: actor.sessionToken };
      await activationAuthority.preflight?.(database, actorId, denials);
      let reservation: ReturnType<typeof denials.reserve> | undefined;
      try {
        return await withActivationWrite(database, async (tx) => {
          const allowed = await activationAuthority.authorize(
            tx,
            identity,
            action,
            userIdSchema.safeParse(targetUserId).success ? targetUserId : undefined,
            env,
          );
          if (allowed === null) throw new ManagedActivationError("INVALID_SESSION");
          if (!allowed) {
            reservation = denials.reserve(actorId);
            const [known] = await tx
              .select({ id: users.id })
              .from(users)
              .where(eq(users.id, actorId));
            throw new SystemAuditDenied("platform_admin_access_denied", known?.id ?? null);
          }
          return operation(tx, { actorId, requestId });
        });
      } catch (error) {
        if (!(error instanceof SystemAuditDenied) || !reservation) throw error;
        await confirmAdminDenial(database, reservation, {
          actorId: error.actorId ?? null,
          requestId,
        });
        throw new ManagedActivationError("FORBIDDEN");
      } finally {
        reservation?.release();
      }
    } catch (error) {
      if (error instanceof ManagedActivationError || error instanceof AdminDenialRateLimitedError)
        throw error;
      // SQL, parámetros y detalles del driver no forman parte del contrato.
      throw new ManagedActivationError("MANAGED_ACTIVATION_FAILED");
    }
  }

  async function issue(tx: Write, userId: string, issuedAt: Date, issuedBy: string) {
    const token = generateActivationToken();
    const tokenDigest = activationTokenDigest(token);
    if (tokenDigest === null) throw new ManagedActivationError("MANAGED_ACTIVATION_FAILED");
    const expiresAt = new Date(issuedAt.getTime() + expiryMs);
    await tx
      .insert(activationTokens)
      .values({ tokenDigest, userId, issuedAt, expiresAt, issuedBy, method });
    return { token, expiresAt };
  }

  async function closeOpenToken(
    tx: Write,
    userId: string,
    now: Date,
  ): Promise<ClosedStatus | null> {
    const [open] = await tx
      .select({ digest: activationTokens.tokenDigest, expiresAt: activationTokens.expiresAt })
      .from(activationTokens)
      .where(
        and(
          eq(activationTokens.purpose, "activation"),
          eq(activationTokens.userId, userId),
          eq(activationTokens.status, "open"),
        ),
      );
    if (!open) return null;

    const status = now >= open.expiresAt ? "expired" : "revoked";
    const [closed] = await tx
      .update(activationTokens)
      .set({ status, closedAt: now })
      .where(
        and(eq(activationTokens.tokenDigest, open.digest), eq(activationTokens.status, "open")),
      )
      .returning({ digest: activationTokens.tokenDigest });
    if (!closed) throw new ManagedActivationError("MANAGED_ACTIVATION_FAILED");
    return status;
  }

  function registerAccount(actor: ManagedActor, identifier: unknown) {
    return write(actor, "register", undefined, async (tx, audit) => {
      const parsed = emailSchema.safeParse(identifier);
      if (!parsed.success) throw new ManagedActivationError("INVALID_INPUT");
      const canonicalIdentifier = parsed.data;
      const now = new Date(clock());
      const [created] = await tx
        .insert(users)
        .values({ id: randomUUID(), canonicalIdentifier, createdAt: now, updatedAt: now })
        .onConflictDoNothing({ target: users.canonicalIdentifier })
        .returning({ id: users.id });
      if (!created) {
        const [existing] = await tx
          .select({ id: users.id })
          .from(users)
          .where(eq(users.canonicalIdentifier, canonicalIdentifier));
        if (!existing) throw new ManagedActivationError("MANAGED_ACTIVATION_FAILED");
        return { created: false as const, userId: existing.id };
      }
      const emission = await issue(tx, created.id, now, actor.userId);
      const subject = { ...audit, targetUserId: created.id };
      await recordSystemAudit(tx, { ...subject, event: "user_created" });
      await recordSystemAudit(tx, { ...subject, event: "activation_token_issued" });
      return { created: true as const, userId: created.id, ...emission };
    });
  }

  function changeToken(
    actor: ManagedActor,
    userId: string,
    regenerate: true,
  ): Promise<{ closed: ClosedStatus | null; token: string; expiresAt: Date }>;
  function changeToken(
    actor: ManagedActor,
    userId: string,
    regenerate: false,
  ): Promise<{ closed: ClosedStatus | null }>;
  function changeToken(actor: ManagedActor, userId: string, regenerate: boolean) {
    return write(actor, regenerate ? "regenerate" : "revoke", userId, async (tx, audit) => {
      if (!userIdSchema.safeParse(userId).success)
        throw new ManagedActivationError("INVALID_INPUT");
      const status = await lockActivationUser(tx, userId);
      if (regenerate && status !== "pending_activation") {
        throw new ManagedActivationError("ACCOUNT_NOT_PENDING");
      }
      const now = new Date(clock());
      const subject = { ...audit, targetUserId: userId };
      const closed = await closeOpenToken(tx, userId, now);
      if (closed !== null) {
        await recordSystemAudit(tx, {
          ...subject,
          event: closed === "expired" ? "activation_token_expired" : "activation_token_revoked",
        });
      }
      if (!regenerate) return { closed } as const;

      const emission = await issue(tx, userId, now, actor.userId);
      await recordSystemAudit(tx, { ...subject, event: "activation_token_issued" });
      return { closed, ...emission };
    });
  }

  return {
    registerAccount,
    revokeActivationToken: (actor: ManagedActor, userId: string) =>
      changeToken(actor, userId, false),
    regenerateActivationToken: (actor: ManagedActor, userId: string) =>
      changeToken(actor, userId, true),
  };
}
