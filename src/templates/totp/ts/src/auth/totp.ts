import { randomBytes, randomUUID } from "node:crypto";
import { and, eq, inArray, lte, ne, or, isNull } from "drizzle-orm";
import { lockAccount } from "../db/activation-write.js";
import { lockSession } from "../db/session-write.js";
import type { AuthDatabase } from "../db/session-write.js";
import { users } from "../db/schema.js";
import { backups, factors, challenges } from "../db/totp-schema.js";
import { encryptionKey, enrollment, hash, step } from "./totp-crypto.js";
import { recordSystemAudit, SystemAuditDenied } from "./system-audit.js";
import { parseSessionConfig } from "./session-config.js";
import {
  readSession,
  isSessionValid,
  tokenDigest,
  insertSession,
  revokeUserSessions,
} from "./sessions.js";
import { verifyPassword } from "./password-crypto.js";
import { isPasswordWithinLimits } from "./password-limits.js";
import type { createLoginAbuseService } from "./login-abuse.js";

type Tx = Pick<AuthDatabase, "select" | "insert" | "update" | "delete">;
type Factor = typeof factors.$inferSelect;
type Transport = "cookie" | "bearer";
type Method = "google" | "password";
type Audit = { actorId: string; requestId: string };
type Action = "regenerate" | "setup" | "replace" | "disable";
const time = () => Math.floor(Date.now() / 1000);
export async function factor(db: Pick<Tx, "select">, id: string) {
  return (await db.select().from(factors).where(eq(factors.userId, id)))[0];
}

async function issue(
  tx: Tx,
  audit: Audit,
  method: Method,
  transport: Transport,
  version: string,
  purpose: string,
  binding: string | null = null,
  secret?: { seed: string; key: ReturnType<typeof encryptionKey> },
) {
  const token = randomBytes(32).toString("hex"),
    digest = hash(token);
  const expired = tx
    .select({ digest: challenges.digest })
    .from(challenges)
    .where(lte(challenges.expires, time()))
    .limit(32);
  await tx.delete(challenges).where(inArray(challenges.digest, expired));
  const outstanding = await tx
    .select({ id: challenges.digest })
    .from(challenges)
    .where(eq(challenges.userId, audit.actorId))
    .limit(10);
  if (outstanding.length === 10) throw new SystemAuditDenied("login_failed", audit.actorId);
  await tx.insert(challenges).values({
    digest,
    userId: audit.actorId,
    version,
    method,
    transport,
    purpose,
    binding,
    expires: time() + 300,
    pending: secret?.key.seal(audit.actorId, digest, secret.seed),
  });
  await recordSystemAudit(tx, { ...audit, event: "totp_challenged" });
  return { challenge: token, purpose };
}

// Solo tras acreditar la primaria y bajo el bloqueo de cuenta.
export async function challengeLogin(
  tx: Tx,
  userId: string,
  requestId: string,
  method: Method,
  transport: Transport,
) {
  const current = await factor(tx, userId);
  if (!current) return null;
  return issue(
    tx,
    { actorId: userId, requestId },
    method,
    transport,
    current.version,
    current.sealed ? "login" : "emergency",
  );
}

export async function verifyFactor(
  tx: Tx,
  current: Factor,
  code: string,
  key: ReturnType<typeof encryptionKey>,
) {
  if (!current.sealed || current.keyId !== key.id) return false;
  const { userId, version } = current;
  const accepted = step(key.open(userId, version, current.sealed), code, current.lastStep);
  if (accepted === null) return false;
  const rows = await tx
    .update(factors)
    .set({ lastStep: accepted })
    .where(
      and(
        eq(factors.userId, userId),
        eq(factors.version, version),
        eq(factors.lastStep, current.lastStep),
      ),
    )
    .returning({ id: factors.userId });
  return rows.length === 1;
}

async function newCodes(tx: Tx, userId: string, version: string) {
  const codes = Array.from({ length: 10 }, () => randomBytes(16).toString("hex"));
  await tx.delete(backups).where(eq(backups.userId, userId));
  await tx.insert(backups).values(codes.map((code) => ({ userId, version, digest: hash(code) })));
  return codes;
}

export async function createTotp(
  db: AuthDatabase,
  env: NodeJS.ProcessEnv,
  transport: Transport,
  abuse: ReturnType<typeof createLoginAbuseService>,
) {
  const key = encryptionKey(env),
    config = parseSessionConfig(env);
  if (
    (
      await db
        .select({ id: factors.userId })
        .from(factors)
        .where(ne(factors.keyId, key.id))
        .limit(1)
    ).length
  )
    throw Error("AUTH_TOTP_ENCRYPTION_KEY incompatible. Restaura la clave original.");

  async function validSession(tx: Tx, userId: string, binding: string) {
    await lockSession(tx, binding);
    const [s] = await readSession(tx, binding);
    return isSessionValid(config, s, Date.now()) && s.userId === userId;
  }
  async function deny(tx: Tx, audit: Audit) {
    await recordSystemAudit(tx, { ...audit, event: "totp_denied" });
    return null;
  }

  async function manage(
    session: unknown,
    action: Action,
    password: string,
    code: string,
    requestId: string,
    googleProof?: { userId: string; sessionHash: string; expires: number },
  ) {
    const binding = tokenDigest(session);
    if (!binding) return null;
    const [s] = await readSession(db, binding);
    if (!isSessionValid(config, s, Date.now())) return null;
    const userId = s.userId,
      audit = { actorId: userId, requestId };
    if (!(await abuse.consumeTotp(userId)).accepted) return null;
    const [candidate] = await db
      .select({ password: users.passwordHash })
      .from(users)
      .where(eq(users.id, userId));
    if (!candidate) return null;
    const phc = candidate.password;
    const primary = phc
      ? !!password && isPasswordWithinLimits(password) && (await verifyPassword(password, phc))
      : googleProof?.userId === userId && googleProof.sessionHash === binding;
    return db.transaction(async (tx) => {
      const account = await lockAccount(tx, userId);
      if (
        !primary ||
        account?.status !== "active" ||
        account.passwordHash !== phc ||
        !(await validSession(tx, userId, binding)) ||
        (!phc && (!googleProof || googleProof.expires <= Date.now()))
      )
        return deny(tx, audit);
      const current = await factor(tx, userId);
      if (
        action === "setup" ? !!current : !current || !(await verifyFactor(tx, current, code, key))
      )
        return deny(tx, audit);
      if (action === "regenerate" && current) {
        const codes = await newCodes(tx, userId, current.version);
        await revokeUserSessions(tx, userId, new Date());
        await recordSystemAudit(tx, { ...audit, event: "totp_codes_regenerated" });
        return { codes };
      }
      if (action === "disable") {
        await tx.delete(backups).where(eq(backups.userId, userId));
        await tx.delete(factors).where(eq(factors.userId, userId));
        await revokeUserSessions(tx, userId, new Date());
        await recordSystemAudit(tx, { ...audit, event: "totp_disabled" });
        return { changed: true };
      }
      const data = enrollment(account.canonicalIdentifier);
      const receipt = await issue(
        tx,
        audit,
        phc ? "password" : "google",
        transport,
        current?.version ?? "none",
        action,
        binding,
        { seed: data.seed, key },
      );
      return { ...receipt, ...data };
    });
  }

  async function complete(
    token: string,
    session: unknown,
    action: "verify" | "confirm" | "cancel" | "restore" | "emergency",
    code: string,
    requestId: string,
  ) {
    const digest = hash(token);
    const [hint] = await db
      .select({ userId: challenges.userId })
      .from(challenges)
      .where(eq(challenges.digest, digest));
    if (!hint) return null;
    const { userId } = hint,
      audit = { actorId: userId, requestId };
    if (action !== "cancel" && !(await abuse.consumeTotp(userId)).accepted) return null;
    return db.transaction(async (tx) => {
      const account = await lockAccount(tx, userId);
      const [c] = await tx.select().from(challenges).where(eq(challenges.digest, digest));
      if (
        !c ||
        c.transport !== transport ||
        account?.status !== "active" ||
        c.userId !== userId ||
        c.expires <= time()
      )
        return null;
      if (action === "cancel") {
        await tx.delete(challenges).where(eq(challenges.digest, digest));
        return { cancelled: true };
      }
      if (
        c.binding &&
        (tokenDigest(session) !== c.binding || !(await validSession(tx, userId, c.binding)))
      )
        return deny(tx, audit);
      const current = await factor(tx, userId);
      if (c.tries >= 5 || c.version !== (current?.version ?? "none") || c.expires <= time())
        return null;
      const changed = await tx
        .update(challenges)
        .set({ tries: c.tries + 1 })
        .where(and(eq(challenges.digest, digest), eq(challenges.tries, c.tries)))
        .returning({ digest: challenges.digest });
      if (changed.length !== 1) return null;
      if (action === "verify" && c.purpose === "login" && current) {
        if (!(await verifyFactor(tx, current, code, key))) return deny(tx, audit);
        await tx.delete(challenges).where(eq(challenges.digest, digest));
        const access = await insertSession(tx, userId, config, Date.now());
        await recordSystemAudit(tx, { ...audit, event: "login_succeeded" });
        return { access };
      }
      if (
        current &&
        !c.pending &&
        ((action === "restore" && c.purpose === "login") ||
          (action === "emergency" && c.purpose === "emergency" && !current.sealed))
      ) {
        const expires = time() + 300;
        const replacement = randomBytes(32).toString("hex"),
          nextDigest = hash(replacement);
        if (action === "restore") {
          const reserved = await tx
            .update(backups)
            .set({ reservation: nextDigest, until: expires })
            .where(
              and(
                eq(backups.userId, userId),
                eq(backups.version, current.version),
                eq(backups.digest, hash(code)),
                or(isNull(backups.until), lte(backups.until, time())),
              ),
            )
            .returning({ id: backups.userId });
          if (!reserved.length) return deny(tx, audit);
        }
        const data = enrollment(account.canonicalIdentifier);
        await tx
          .update(challenges)
          .set({
            digest: nextDigest,
            tries: 0,
            pending: key.seal(userId, nextDigest, data.seed),
            purpose: action,
            expires,
          })
          .where(eq(challenges.digest, digest));
        await recordSystemAudit(tx, { ...audit, event: "totp_recovery_started" });
        return { challenge: replacement, purpose: action, ...data };
      }
      if (action !== "confirm" || !c.pending) return deny(tx, audit);
      const seed = key.open(userId, digest, c.pending);
      const lastStep = step(seed, code, -1);
      if (lastStep === null) return deny(tx, audit);
      if (c.purpose === "restore") {
        const consumed = await tx
          .delete(backups)
          .where(
            and(
              eq(backups.userId, userId),
              eq(backups.version, c.version),
              eq(backups.reservation, digest),
              eq(backups.until, c.expires),
            ),
          )
          .returning({ id: backups.userId });
        if (consumed.length !== 1) return deny(tx, audit);
        await recordSystemAudit(tx, { ...audit, event: "totp_backup_used" });
      }
      const version = randomUUID();
      const next = {
        userId,
        version,
        keyId: key.id,
        sealed: key.seal(userId, version, seed),
        lastStep,
      };
      await tx
        .insert(factors)
        .values(next)
        .onConflictDoUpdate({ target: factors.userId, set: next });
      await revokeUserSessions(tx, userId, new Date());
      await recordSystemAudit(tx, { ...audit, event: current ? "totp_replaced" : "totp_enabled" });
      return { codes: await newCodes(tx, userId, version) };
    });
  }
  return { manage, complete };
}
