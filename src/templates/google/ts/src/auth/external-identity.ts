// @@INSERT:factorImport@@
import { and, eq } from "drizzle-orm";
import { lockAccount } from "../db/activation-write.js";
import { externalIdentities } from "../db/google-schema.js";
import { users } from "../db/schema.js";
import { lockSession } from "../db/session-write.js";
import type { AuthDatabase } from "../db/session-write.js";
import { isInitialAdministrator } from "./initial-administrator.js";
import { verifyPassword } from "./password-crypto.js";
import { isPasswordWithinLimits } from "./password-limits.js";
import { parseSessionConfig } from "./session-config.js";
import {
  insertSession,
  isSessionValid,
  readSession,
  revokeUserSessions,
  tokenDigest,
} from "./sessions.js";
import { recordSystemAudit, SystemAuditDenied, withSystemAudit } from "./system-audit.js";

export const issuer = "https://accounts.google.com";
type Proof = { userId: string; sessionHash: string };
type Write = Pick<AuthDatabase, "select" | "insert" | "update" | "delete">;

// SQLite rechaza incluso INSERT OR REPLACE antes de resolver el conflicto único.
export async function subjectTaken(tx: Pick<Write, "select">, subject: string) {
  const [bound] = await tx
    .select({ id: externalIdentities.userId })
    .from(externalIdentities)
    .where(and(eq(externalIdentities.issuer, issuer), eq(externalIdentities.subject, subject)));
  return !!bound;
}

export async function removeExternal(tx: Write, userId: string) {
  const removed = await tx
    .delete(externalIdentities)
    .where(eq(externalIdentities.userId, userId))
    .returning({ id: externalIdentities.userId });
  return removed.length !== 0;
}

export function externalIdentity(database: AuthDatabase, env = process.env) {
  const config = parseSessionConfig(env);
  async function identity(tx: Pick<Write, "select">, userId: string) {
    const [row] = await tx
      .select()
      .from(externalIdentities)
      .where(and(eq(externalIdentities.userId, userId), eq(externalIdentities.issuer, issuer)));
    return row;
  }
  async function current(token: unknown) {
    const sessionHash = tokenDigest(token);
    if (!sessionHash) return null;
    const [session] = await readSession(database, sessionHash);
    if (
      !isSessionValid(config, session, Date.now()) ||
      (await isInitialAdministrator(database, session.userId))
    )
      return null;
    return { userId: session.userId, sessionHash };
  }
  async function reauthenticate(proof: Proof, password: unknown) {
    if (!password || !isPasswordWithinLimits(password)) return false;
    const [account] = await database
      .select({ phc: users.passwordHash })
      .from(users)
      .where(eq(users.id, proof.userId));
    return !!account?.phc && (await verifyPassword(password, account.phc));
  }
  // Solo el canje OIDC validado proporciona un subject. null significa retirada local.
  async function change(proof: Proof, subject: string | null, requestId: string, deadline: number) {
    const { userId, sessionHash } = proof;
    const deny = () => new SystemAuditDenied("external_identity_denied", userId);
    return withSystemAudit(database, { actorId: userId, requestId }, async (tx) => {
      const account = await lockAccount(tx, userId);
      if (
        account?.status !== "active" ||
        !account.passwordHash ||
        (await isInitialAdministrator(tx, userId))
      )
        throw deny();
      await lockSession(tx, sessionHash);
      const [session] = await readSession(tx, sessionHash);
      const now = Date.now();
      if (now >= deadline || !isSessionValid(config, session, now) || session.userId !== userId)
        throw deny();
      if (subject === null) {
        if (!(await removeExternal(tx, userId))) return false;
      } else {
        const existing = await identity(tx, userId);
        if (existing?.subject === subject) return false;
        if (existing || (await subjectTaken(tx, subject))) throw deny();
        const rows = await tx
          .insert(externalIdentities)
          .values({ userId, issuer, subject, createdAt: new Date(now) })
          .onConflictDoNothing()
          .returning({ id: externalIdentities.userId });
        if (!rows.length || Date.now() >= deadline) throw deny();
      }
      await revokeUserSessions(tx, userId, new Date(now));
      await recordSystemAudit(tx, {
        actorId: userId,
        requestId,
        event: subject === null ? "external_identity_removed" : "external_identity_linked",
      });
      return true;
    });
  }
  async function login(subject: string, requestId: string, deadline: number, started = Infinity) {
    return withSystemAudit(database, { actorId: null, requestId }, async (tx) => {
      const [match] = await tx
        .select({ id: externalIdentities.userId })
        .from(externalIdentities)
        .where(and(eq(externalIdentities.issuer, issuer), eq(externalIdentities.subject, subject)));
      if (!match) throw new SystemAuditDenied("login_failed");
      const account = await lockAccount(tx, match.id);
      const linked = await identity(tx, match.id);
      if (
        account?.status !== "active" ||
        (await isInitialAdministrator(tx, match.id)) ||
        linked?.subject !== subject ||
        linked.createdAt.getTime() > started ||
        Date.now() >= deadline
      )
        throw new SystemAuditDenied("login_failed");
      // @@INSERT:secondFactor@@
      const token = await insertSession(tx, match.id, config, Date.now());
      await recordSystemAudit(tx, { actorId: match.id, requestId, event: "login_succeeded" });
      return token;
    });
  }
  return {
    current,
    reauthenticate,
    change,
    login,
    matches: async (userId: string, subject: string) =>
      (await identity(database, userId))?.subject === subject,
    linked: async (userId: string) => !!(await identity(database, userId)),
  };
}
