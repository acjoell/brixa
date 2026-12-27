import { and, eq, gt } from "drizzle-orm";
import type { AuthDatabase, SessionWrite } from "../db/session-write.js";
import { lockSession } from "../db/session-write.js";
import { lockAccount } from "../db/activation-write.js";
import { activationTokens, users } from "../db/schema.js";
import { externalIdentities, type attempts } from "../db/google-schema.js";
import { activationTokenDigest } from "./activation-token.js";
import { issuer, subjectTaken } from "./external-identity.js";
import { emailSchema } from "./email.js";
import { recoveryAuthority } from "./managed-recovery.js";
import { isInitialAdministrator } from "./initial-administrator.js";
import { isSessionValid, readSession, revokeUserSessions } from "./sessions.js";
import { parseSessionConfig } from "./session-config.js";
import { hashPassword } from "./password-crypto.js";
import { acceptsNewPassword, parsePasswordPolicy, PasswordPolicyError } from "./password-policy.js";
import { recordSystemAudit, SystemAuditDenied, withSystemAudit } from "./system-audit.js";

type Attempt = typeof attempts.$inferSelect;
const deny = () => new SystemAuditDenied("external_identity_denied");

export function trustedEmail(claims: Record<string, unknown>) {
  const email = emailSchema.safeParse(claims.email);
  if (!email.success || claims.email_verified !== true) return null;
  const domain = email.data.split("@")[1];
  return domain === "gmail.com" ||
    (typeof claims.hd === "string" && claims.hd.toLowerCase() === domain)
    ? email.data
    : null;
}

export async function invitation(
  db: AuthDatabase,
  token: string,
  purpose: "activation" | "recovery",
) {
  const linkDigest = activationTokenDigest(token);
  if (!linkDigest) return null;
  const [row] = await db
    .select({ userId: activationTokens.userId })
    .from(activationTokens)
    .where(
      and(
        eq(activationTokens.tokenDigest, linkDigest),
        eq(activationTokens.status, "open"),
        eq(activationTokens.purpose, purpose),
        gt(activationTokens.expiresAt, new Date()),
      ),
    );
  return row ? { userId: row.userId, linkDigest } : null;
}

export async function bind(
  tx: Pick<SessionWrite, "select" | "insert" | "update" | "delete">,
  userId: string,
  subject: string,
  requestId: string,
  deadline: number,
) {
  const now = new Date();
  if (await subjectTaken(tx, subject)) throw deny();
  const [linked] = await tx
    .insert(externalIdentities)
    .values({ userId, issuer, subject, createdAt: now })
    .onConflictDoNothing()
    .returning({ id: externalIdentities.userId });
  if (!linked || Date.now() >= deadline) throw deny();
  await tx
    .update(users)
    .set({ status: "active", recoveryMethod: null, updatedAt: now })
    .where(eq(users.id, userId));
  await revokeUserSessions(tx, userId, now);
  await recordSystemAudit(tx, { actorId: userId, requestId, event: "external_identity_linked" });
}

export async function enroll(
  db: AuthDatabase,
  attempt: Attempt,
  email: string,
  subject: string,
  requestId: string,
) {
  const { userId, linkDigest } = attempt;
  if (!userId || !linkDigest) throw deny();
  return withSystemAudit(db, { actorId: null, requestId }, async (tx) => {
    const [link] = await tx
      .select()
      .from(activationTokens)
      .where(eq(activationTokens.tokenDigest, linkDigest));
    if (!link || link.userId !== userId || !["activation", "recovery"].includes(link.purpose))
      throw deny();
    const recovery = link.purpose === "recovery";
    if (!recovery && !["external", "either"].includes(link.method)) throw deny();
    if (
      recovery &&
      (link.method !== "google" ||
        !link.issuedBy ||
        link.issuedBy === userId ||
        !(await recoveryAuthority(tx, link.issuedBy, requestId)))
    )
      throw deny();
    const user = await lockAccount(tx, userId);
    if (
      user?.status !== (recovery ? "pending_recovery" : "pending_activation") ||
      user.passwordHash ||
      user.canonicalIdentifier !== email ||
      (recovery && user.recoveryMethod !== "google")
    )
      throw deny();
    const now = new Date();
    const [used] = await tx
      .update(activationTokens)
      .set({ status: "consumed", closedAt: now })
      .where(
        and(
          eq(activationTokens.userId, userId),
          eq(activationTokens.tokenDigest, linkDigest),
          eq(activationTokens.purpose, link.purpose),
          eq(activationTokens.method, link.method),
          eq(activationTokens.status, "open"),
          gt(activationTokens.expiresAt, now),
        ),
      )
      .returning({ id: activationTokens.userId });
    if (!used) throw deny();
    await bind(tx, userId, subject, requestId, attempt.expiresAt.getTime());
    const audit = { actorId: userId, requestId };
    if (!recovery) await recordSystemAudit(tx, { ...audit, event: "activation_token_consumed" });
    await recordSystemAudit(tx, {
      ...audit,
      event: recovery ? "recovery_completed" : "account_activated",
    });
  });
}

type Proof = { userId: string; sessionHash: string };
// La acreditación breve solo autoriza fijar la primera clave en la misma sesión.
export async function firstPassword(
  db: AuthDatabase,
  proof: Proof,
  receipt: Attempt,
  password: string,
  requestId: string,
  env: NodeJS.ProcessEnv,
) {
  const { userId, sessionHash } = proof;
  if (
    receipt.userId !== userId ||
    receipt.sessionHash !== sessionHash ||
    receipt.purpose !== "verified"
  )
    return false;
  const [candidate] = await db
    .select({ email: users.canonicalIdentifier })
    .from(users)
    .where(eq(users.id, userId));
  if (!candidate || !acceptsNewPassword(password, candidate.email, parsePasswordPolicy(env)))
    throw new PasswordPolicyError();
  const passwordHash = await hashPassword(password);
  return db.transaction(async (tx) => {
    const current = await lockAccount(tx, userId);
    await lockSession(tx, sessionHash);
    const [session] = await readSession(tx, sessionHash);
    if (
      current?.status !== "active" ||
      current.passwordHash ||
      current.canonicalIdentifier !== candidate.email ||
      (await isInitialAdministrator(tx, userId)) ||
      !isSessionValid(parseSessionConfig(env), session, Date.now()) ||
      session.userId !== userId ||
      receipt.expiresAt.getTime() <= Date.now()
    )
      return false;
    const now = new Date();
    await tx.update(users).set({ passwordHash, updatedAt: now }).where(eq(users.id, userId));
    await revokeUserSessions(tx, userId, now);
    await recordSystemAudit(tx, { actorId: userId, requestId, event: "password_changed" });
    return true;
  });
}
