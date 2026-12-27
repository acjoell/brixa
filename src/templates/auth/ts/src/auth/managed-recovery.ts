import { and, eq, gt } from "drizzle-orm";
import { lockAccount, hasActivationAuthority } from "../db/activation-write.js";
import { lockSession } from "../db/session-write.js";
import type { AuthDatabase, SessionWrite } from "../db/session-write.js";
import { activationTokens, users } from "../db/schema.js";
import { activationTokenDigest, generateActivationToken } from "./activation-token.js";
import { isInitialAdministrator } from "./initial-administrator.js";
import type { createLoginAbuseService } from "./login-abuse.js";
import { hashPassword, verifyPassword } from "./password-crypto.js";
import { isPasswordWithinLimits } from "./password-limits.js";
import { acceptsNewPassword, parsePasswordPolicy, PasswordPolicyError } from "./password-policy.js";
import { parseSessionConfig } from "./session-config.js";
import { readSession, isSessionValid, tokenDigest, revokeUserSessions } from "./sessions.js";
import { recordSystemAudit, SystemAuditDenied, withSystemAudit } from "./system-audit.js";
// @@INSERT:imports@@

export async function recoveryAuthority(
  tx: Pick<SessionWrite, "select">,
  id: string,
  requestId: string,
  protect = true,
) {
  const principal = protect ? hasActivationAuthority : isInitialAdministrator;
  if (!requestId || !(await principal(tx, id))) return false;
  // @@INSERT:authority@@
  return true;
}

export function managedRecovery(
  db: AuthDatabase,
  abuse: ReturnType<typeof createLoginAbuseService>,
  env = process.env,
) {
  const config = parseSessionConfig(env),
    policy = parsePasswordPolicy(env);
  async function issue(
    actorId: string,
    sessionToken: unknown,
    userId: string,
    password: string,
    requestId: string,
    // @@INSERT:secondFactorInput@@
  ) {
    const hash = tokenDigest(sessionToken);
    const audit = {
      actorId,
      requestId,
      // @@INSERT:target@@
    };
    if (!hash || !(await abuse.consumeRecovery(actorId)).accepted) return null;
    // @@INSERT:limitFactor@@
    const [principal] = await db
      .select({ phc: users.passwordHash })
      .from(users)
      .where(eq(users.id, actorId));
    if (
      actorId === userId ||
      !(await isInitialAdministrator(db, actorId)) ||
      !principal?.phc ||
      !isPasswordWithinLimits(password) ||
      !(await verifyPassword(password, principal.phc)) ||
      !(await abuse.consumeRecovery(userId)).accepted
    ) {
      await db.transaction((tx) =>
        recordSystemAudit(tx, { actorId, requestId, event: "recovery_denied" }),
      );
      return null;
    }
    const token = generateActivationToken();
    const deny = () => new SystemAuditDenied("recovery_denied");
    try {
      return await withSystemAudit(db, audit, async (tx) => {
        if (
          !(await recoveryAuthority(tx, actorId, requestId)) ||
          (await lockAccount(tx, actorId))?.passwordHash !== principal.phc
        )
          throw deny();
        const account = await lockAccount(tx, userId);
        await lockSession(tx, hash);
        const [session] = await readSession(tx, hash);
        if (
          !isSessionValid(config, session, Date.now()) ||
          session.userId !== actorId ||
          !account ||
          !["active", "pending_recovery"].includes(account.status)
        )
          throw deny();
        // @@INSERT:checkFactor@@
        const permitted = [
          "password",
          // @@INSERT:allowed@@
        ];
        const method =
          account.status === "pending_recovery"
            ? account.recoveryMethod
            : permitted[account.passwordHash ? 0 : 1];
        if (!method || !permitted.includes(method)) throw deny();
        const issuedAt = new Date(),
          expiresAt = new Date(issuedAt.getTime() + 900000);
        const closed = await tx
          .update(activationTokens)
          .set({ status: "revoked", closedAt: issuedAt })
          .where(and(eq(activationTokens.userId, userId), eq(activationTokens.status, "open")))
          .returning({ id: activationTokens.userId });
        if (closed.length) await recordSystemAudit(tx, { ...audit, event: "recovery_invalidated" });
        await tx
          .update(users)
          .set({
            status: "pending_recovery",
            recoveryMethod: method,
            passwordHash: null,
            updatedAt: issuedAt,
          })
          .where(eq(users.id, userId));
        // @@INSERT:invalidate@@
        await revokeUserSessions(tx, userId, issuedAt);
        await tx.insert(activationTokens).values({
          userId,
          tokenDigest: activationTokenDigest(token)!,
          issuedAt,
          expiresAt,
          purpose: "recovery",
          issuedBy: actorId,
          method,
        });
        await recordSystemAudit(tx, { ...audit, event: "recovery_issued" });
        return { token, expiresAt };
      });
    } catch (error) {
      if (error instanceof SystemAuditDenied) return null;
      throw error;
    }
  }

  async function complete(token: string, password: string, requestId: string) {
    const digest = activationTokenDigest(token);
    if (!digest) return false;
    const open = and(
      eq(activationTokens.tokenDigest, digest),
      eq(activationTokens.purpose, "recovery"),
      eq(activationTokens.method, "password"),
      eq(activationTokens.status, "open"),
    );
    const [link] = await db
      .select({
        userId: activationTokens.userId,
        issuer: activationTokens.issuedBy,
        email: users.canonicalIdentifier,
      })
      .from(activationTokens)
      .innerJoin(users, eq(users.id, activationTokens.userId))
      .where(
        and(open, gt(activationTokens.expiresAt, new Date()), eq(users.status, "pending_recovery")),
      );
    if (!link?.issuer || !(await abuse.consumeRecovery(digest)).accepted) return false;
    const { issuer, userId, email } = link;
    if (!acceptsNewPassword(password, email, policy)) throw new PasswordPolicyError();
    const passwordHash = await hashPassword(password);
    return db.transaction(async (tx) => {
      if (issuer === userId || !(await recoveryAuthority(tx, issuer, requestId))) return false;
      const current = await lockAccount(tx, userId);
      if (
        current?.status !== "pending_recovery" ||
        current.recoveryMethod !== "password" ||
        current.canonicalIdentifier !== email
      )
        return false;
      const now = new Date();
      const [used] = await tx
        .update(activationTokens)
        .set({ status: "consumed", closedAt: now })
        .where(
          and(
            open,
            eq(activationTokens.issuedBy, issuer),
            eq(activationTokens.userId, userId),
            gt(activationTokens.expiresAt, now),
          ),
        )
        .returning({ id: activationTokens.userId });
      if (!used) return false;
      await tx
        .update(users)
        .set({ passwordHash, status: "active", recoveryMethod: null, updatedAt: now })
        .where(eq(users.id, userId));
      await revokeUserSessions(tx, userId, now);
      await recordSystemAudit(tx, { actorId: userId, requestId, event: "recovery_completed" });
      return true;
    });
  }
  async function status(userId: string, requestId: string) {
    const [account] = await db
      .select({ hash: users.passwordHash })
      .from(users)
      .where(eq(users.id, userId));
    return {
      local: !!account?.hash,
      canIssue: await recoveryAuthority(db, userId, requestId, false),
    };
  }
  async function validate(token: string) {
    const digest = activationTokenDigest(token);
    if (!digest) return null;
    const [link] = await db
      .select({ method: activationTokens.method })
      .from(activationTokens)
      .innerJoin(users, eq(users.id, activationTokens.userId))
      .where(
        and(
          eq(activationTokens.tokenDigest, digest),
          eq(activationTokens.status, "open"),
          eq(activationTokens.purpose, "recovery"),
          eq(users.status, "pending_recovery"),
          eq(users.recoveryMethod, activationTokens.method),
          gt(activationTokens.expiresAt, new Date()),
        ),
      );
    return link?.method;
  }
  return { issue, complete, status, validate };
}
