import { Buffer } from "node:buffer";
import { createHmac, randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { URL } from "node:url";
import { and, count, eq, gt, inArray, min, sql } from "drizzle-orm";
import { z } from "zod";
import { readActivation, withActivationWrite } from "../db/activation-write.js";
import type { ActivationDatabase } from "../db/activation-write.js";
import {
  expiredLoginAbuseKeys,
  expiredLoginReservations,
  loginAbuseNow,
} from "../db/login-abuse-write.js";
import {
  loginAbuseCounters as counters,
  loginIdentifierReservations as reservations,
} from "../db/schema.js";
import { emailSchema } from "./email.js";
import { recordSystemAudit } from "./system-audit.js";

type Write = Parameters<Parameters<typeof withActivationWrite>[1]>[0];
type Reservation = { id: string; keyDigest: string };
const reservationMs = 60_000;

const positiveInteger = z
  .string()
  .regex(/^[1-9][0-9]*(?![\s\S])/)
  .transform(Number)
  .pipe(z.int().min(1).max(2_147_483_647));

const config = z.object({
  LOGIN_IDENTIFIER_FAILURE_LIMIT: positiveInteger.default(5),
  LOGIN_IP_REQUEST_LIMIT: positiveInteger.default(10),
  LOGIN_ABUSE_WINDOW_MINUTES: positiveInteger.default(15),
  ACTIVATION_IP_REQUEST_LIMIT: positiveInteger.default(10),
  ACTIVATION_ABUSE_WINDOW_MINUTES: positiveInteger.default(15),
  ACTIVATION_VALIDATION_IP_REQUEST_LIMIT: positiveInteger.default(20),
  ACTIVATION_VALIDATION_ABUSE_WINDOW_MINUTES: positiveInteger.default(15),
  AUTH_PASSWORD_CHANGE_USER_REQUEST_LIMIT: positiveInteger.default(5),
  AUTH_PASSWORD_CHANGE_WINDOW_MINUTES: positiveInteger.default(15),
  LOGIN_ABUSE_HMAC_KEY: z
    .string()
    .length(64)
    .regex(/^[0-9a-f]{64}$/),
});

function canonicalIp(ip: string): string {
  const version = typeof ip === "string" && !ip.includes("%") ? isIP(ip) : 0;
  if (version === 4) return ip;
  if (version !== 6) throw new Error("LOGIN_ABUSE_INVALID_IP");
  const host = new URL("http://[" + ip + "]").hostname.slice(1, -1);
  const [, highHex, lowHex] = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(host) ?? [];
  if (!highHex || !lowHex) return host;
  const high = Number.parseInt(highHex, 16);
  const low = Number.parseInt(lowHex, 16);
  return [high >>> 8, high & 255, low >>> 8, low & 255].join(".");
}

export function createLoginAbuseService(
  database: ActivationDatabase,
  env: Record<string, unknown> = process.env,
) {
  const settings = config.safeParse(env);
  if (!settings.success) {
    throw new Error("LOGIN_ABUSE_INVALID_CONFIG: " + String(settings.error.issues[0].path[0]));
  }

  const {
    LOGIN_ABUSE_HMAC_KEY: secret,
    LOGIN_ABUSE_WINDOW_MINUTES: minutes,
    LOGIN_IP_REQUEST_LIMIT: ipLimit,
    LOGIN_IDENTIFIER_FAILURE_LIMIT: identifierLimit,
  } = settings.data;
  const key = Buffer.from(secret, "hex");
  const windowMs = minutes * 60_000;

  const digest = (
    kind:
      "ip" | "identifier" | "activation-ip" | "activation-validation-ip" | "password-change-user",
    value: string,
  ) =>
    createHmac("sha256", key)
      .update(kind + ":" + value)
      .digest("hex");

  function identifierKey(identifier: string) {
    const normalized = emailSchema.safeParse(identifier);
    if (!normalized.success) throw new Error("LOGIN_ABUSE_INVALID_IDENTIFIER");
    return digest("identifier", normalized.data);
  }

  async function storage<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch {
      // Driver errors can contain SQL and parameter values.
      throw new Error("LOGIN_ABUSE_STORAGE_FAILED");
    }
  }

  async function status(keyDigest: string, limit: number) {
    const [row] = await storage(() =>
      readActivation(database, (connection) =>
        connection
          .select({ hits: counters.hits, expiresAtMs: counters.expiresAtMs, now: loginAbuseNow })
          .from(counters)
          .where(eq(counters.keyDigest, keyDigest))
          .execute(),
      ),
    );
    return state(row?.hits ?? 0, (row?.expiresAtMs ?? 0) - (row?.now ?? 0), limit);
  }

  function state(hits: number, remainingMs: number, limit: number) {
    const blocked = remainingMs > 0 && hits >= limit;
    return { blocked, retryAfterMs: blocked ? remainingMs : 0 };
  }

  async function lockCounter(tx: Write, keyDigest: string) {
    // PostgreSQL locks the counter even on conflict. SQLite already holds its write lock.
    await tx
      .insert(counters)
      .values({ keyDigest, hits: 0, expiresAtMs: 0 })
      .onConflictDoUpdate({ target: counters.keyDigest, set: { hits: sql`${counters.hits}` } });
    const [row] = await tx
      .select({ hits: counters.hits, expiresAtMs: counters.expiresAtMs, now: loginAbuseNow })
      .from(counters)
      .where(eq(counters.keyDigest, keyDigest));
    if (!row) throw new Error("LOGIN_ABUSE_COUNTER_MISSING");
    return row;
  }

  async function addHit(
    tx: Write,
    keyDigest: string,
    row: Awaited<ReturnType<typeof lockCounter>>,
    durationMs = windowMs,
  ) {
    const active = row.expiresAtMs > row.now;
    const hits = active ? row.hits + 1 : 1;
    const expiresAtMs = active ? row.expiresAtMs : row.now + durationMs;
    if (!Number.isSafeInteger(expiresAtMs)) throw new Error("LOGIN_ABUSE_INVALID_EXPIRY");
    await tx.update(counters).set({ hits, expiresAtMs }).where(eq(counters.keyDigest, keyDigest));
    return { hits, expiresAtMs };
  }

  async function consume(
    keyDigest: string,
    limit: number,
    durationMs = windowMs,
    onThreshold?: (tx: Write) => Promise<void>,
  ) {
    return storage(() =>
      withActivationWrite(database, async (tx) => {
        const row = await lockCounter(tx, keyDigest);
        const current = state(row.hits, row.expiresAtMs - row.now, limit);
        if (current.blocked) return { accepted: false, ...current };

        const { hits, expiresAtMs } = await addHit(tx, keyDigest, row, durationMs);
        if (hits === limit) await onThreshold?.(tx);
        return { accepted: true, ...state(hits, expiresAtMs - row.now, limit) };
      }),
    );
  }

  function liveReservations(keyDigest: string, now: number) {
    return and(eq(reservations.keyDigest, keyDigest), gt(reservations.expiresAtMs, now));
  }

  function reserveIdentifier(identifier: string) {
    const keyDigest = identifierKey(identifier);
    return storage(() =>
      withActivationWrite(database, async (tx) => {
        const row = await lockCounter(tx, keyDigest);
        const remaining = row.expiresAtMs - row.now;
        const hits = remaining > 0 ? row.hits : 0;
        if (hits >= identifierLimit) return { accepted: false as const, retryAfterMs: remaining };

        const [pending] = await tx
          .select({ size: count(), nextExpiry: min(reservations.expiresAtMs) })
          .from(reservations)
          .where(liveReservations(keyDigest, row.now));
        if (!pending) throw new Error("LOGIN_ABUSE_RESERVATIONS_MISSING");
        if (hits + pending.size >= identifierLimit && pending.nextExpiry !== null) {
          const remainingLease = pending.nextExpiry - row.now;
          return {
            accepted: false as const,
            retryAfterMs: hits > 0 ? Math.min(remaining, remainingLease) : remainingLease,
          };
        }

        const reservation = { id: randomUUID(), keyDigest };
        await tx
          .insert(reservations)
          .values({ ...reservation, expiresAtMs: row.now + reservationMs });
        return { accepted: true as const, reservation };
      }),
    );
  }

  // Consume the capability once. An expired or already finalized reservation never authorizes
  // a session, increments the counter or creates audit events.
  function finishIdentifier(reservation: Reservation, failure: { requestId: string } | null) {
    const { id, keyDigest } = reservation;
    return storage(() =>
      withActivationWrite(database, async (tx) => {
        const row = await lockCounter(tx, keyDigest);
        const [deleted] = await tx
          .delete(reservations)
          .where(and(eq(reservations.id, id), liveReservations(keyDigest, row.now)))
          .returning({ id: reservations.id });
        if (!deleted) return false;

        if (failure !== null) {
          const { hits } = await addHit(tx, keyDigest, row);
          const context = { actorId: null, requestId: failure.requestId };
          await recordSystemAudit(tx, { ...context, event: "login_failed" });
          if (hits === identifierLimit)
            await recordSystemAudit(tx, { ...context, event: "brute_force_detected" });
        }
        return true;
      }),
    );
  }

  return {
    // @@INSERT:providerBudget@@
    consumeIp: (ip: string) => consume(digest("ip", canonicalIp(ip)), ipLimit),
    // Preserve the confirmation namespace of deployed projects.
    consumeActivationIp: (ip: string) =>
      consume(
        digest("activation-ip", canonicalIp(ip)),
        settings.data.ACTIVATION_IP_REQUEST_LIMIT,
        settings.data.ACTIVATION_ABUSE_WINDOW_MINUTES * 60_000,
      ),
    consumeActivationValidationIp: (ip: string) =>
      consume(
        digest("activation-validation-ip", canonicalIp(ip)),
        settings.data.ACTIVATION_VALIDATION_IP_REQUEST_LIMIT,
        settings.data.ACTIVATION_VALIDATION_ABUSE_WINDOW_MINUTES * 60_000,
      ),
    consumeRecovery: (id: string) => consume(digest("identifier", "recovery:" + id), 5, 900000),
    consumePasswordChange: (userId: string, requestId: string) =>
      consume(
        digest("password-change-user", userId),
        settings.data.AUTH_PASSWORD_CHANGE_USER_REQUEST_LIMIT,
        settings.data.AUTH_PASSWORD_CHANGE_WINDOW_MINUTES * 60_000,
        (tx) =>
          recordSystemAudit(tx, {
            event: "password_change_abuse_detected",
            actorId: userId,
            requestId,
          }),
      ),
    // Status is a snapshot. Call consumeIp to decide and account for IP admission.
    ipStatus: (ip: string) => status(digest("ip", canonicalIp(ip)), ipLimit),
    // Records an observed failure. This does not reserve a slot before verification.
    recordFailure: (identifier: string) => consume(identifierKey(identifier), identifierLimit),
    reserveIdentifier,
    finishIdentifier,
    identifierStatus: (identifier: string) => status(identifierKey(identifier), identifierLimit),
    // One bounded transaction per invocation. Scheduling belongs to the caller.
    cleanupExpired: () =>
      storage(() =>
        withActivationWrite(database, async (tx) => {
          const rows = await expiredLoginAbuseKeys(tx, 100);
          if (rows.length > 0)
            await tx.delete(counters).where(
              inArray(
                counters.keyDigest,
                rows.map((row) => row.keyDigest),
              ),
            );
          const expired = await expiredLoginReservations(tx, 100);
          if (expired.length > 0)
            await tx.delete(reservations).where(
              inArray(
                reservations.id,
                expired.map(({ id }) => id),
              ),
            );
          return rows.length;
        }),
      ),
  };
}
