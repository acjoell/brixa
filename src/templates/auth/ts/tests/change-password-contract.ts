import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { setImmediate } from "node:timers/promises";
import { and, eq, isNull } from "drizzle-orm";
import { Argon2SaturatedError, getArgon2Limiter } from "../src/auth/argon2-limiter.js";
import { bootstrapInitialAdministrator } from "../src/auth/bootstrap.js";
import { createPasswordChangeService } from "../src/auth/change-password.js";
import { testLogin, testLoginEnv } from "./login-contract.js";
import { createLoginAbuseService } from "../src/auth/login-abuse.js";
import { hashPassword } from "../src/auth/password-crypto.js";
import { createSessionService, tokenDigest } from "../src/auth/sessions.js";
import type { ActivationDatabase } from "../src/db/activation-write.js";
import type { AuthDatabase } from "../src/db/session-write.js";
import { auditLogSystem, loginAbuseCounters, sessions, users } from "../src/db/schema.js";

type Database = AuthDatabase;

export function holdWrite(skip = 0) {
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const gate = (database: Database) =>
    new Proxy(database, {
      get(target, key, receiver) {
        if (key !== "transaction") return Reflect.get(target, key, receiver);
        return async (operation: Parameters<Database["transaction"]>[0]) => {
          if (skip > 0) {
            skip--;
            return target.transaction(operation);
          }
          entered.resolve();
          await resume.promise;
          return target.transaction(operation);
        };
      },
    });
  return { gate, entered: entered.promise, release: () => resume.resolve() };
}

export async function interleave<T>(
  barrier: ReturnType<typeof holdWrite>,
  pending: Promise<T>,
  intervene: () => Promise<void>,
) {
  try {
    await Promise.race([
      barrier.entered,
      pending.then(() => {
        throw new Error("La operación terminó antes de la barrera.");
      }),
    ]);
    await intervene();
  } finally {
    barrier.release();
    await pending;
  }
  return pending;
}

export async function checkPasswordChange(
  owner: Database,
  runtime: Database,
  other: Database,
  writer: ActivationDatabase,
  remoteWriter: ActivationDatabase,
  pauseWrite: (
    writer: ActivationDatabase,
    gate: (database: Database) => Database,
  ) => ActivationDatabase,
  failAudit: (
    enabled: boolean,
    event?: "password_changed" | "password_change_abuse_detected",
  ) => Promise<unknown>,
) {
  const email = "change@example.test";
  const old = "initial test credential";
  const next = "replacement test credential";
  const third = "concurrent test credential";
  const { userId } = await bootstrapInitialAdministrator(owner, { email, password: old });
  const outsider = randomUUID();
  let now = Date.now();
  const clock = () => now;
  await owner.insert(users).values({
    id: outsider,
    canonicalIdentifier: "other@example.test",
    passwordHash: await hashPassword(old),
    status: "active",
    createdAt: new Date(now),
    updatedAt: new Date(now),
  });
  const validate = createSessionService(runtime, {}, clock);
  const remoteSessions = createSessionService(other, {}, clock);
  const login = await testLogin(writer, clock);
  const env = {
    LOGIN_ABUSE_HMAC_KEY: randomBytes(32).toString("hex"),
    AUTH_PASSWORD_CHANGE_USER_REQUEST_LIMIT: "30",
  };
  const change = createPasswordChangeService(writer, env, clock);
  const remoteChange = createPasswordChangeService(remoteWriter, env, clock);
  const getCredential = async () =>
    (await runtime.select({ phc: users.passwordHash }).from(users).where(eq(users.id, userId)))[0]
      .phc;
  const activeSessions = () =>
    runtime
      .select({ id: sessions.sessionTokenHash })
      .from(sessions)
      .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
  const events = () =>
    owner.select().from(auditLogSystem).where(eq(auditLogSystem.event, "password_changed"));
  const setStatus = (status: "active" | "disabled") =>
    owner.update(users).set({ status }).where(eq(users.id, userId));
  async function session(password: string, request: string, account = email) {
    const token = await login(account, password, request);
    assert(token);
    return token;
  }

  const first = await session(old, "first");
  const second = await session(old, "second");
  const unrelated = await session(old, "unrelated", "other@example.test");
  const original = await getCredential();
  assert(original);
  for (const [token, current, replacement] of [
    [userId, old, next],
    ["f".repeat(64), old, next],
    [first, "invalid current", next],
    [first, old, ""],
    [first, old, "😀".repeat(129)],
    [first, old, "\ud800"],
  ])
    assert.equal(await change(token, current, replacement, "rejected"), false);
  for (const replacement of ["too short", "CHANGE@EXAMPLE.TEST"]) {
    await assert.rejects(change(first, old, replacement, "rejected"), {
      message: "PASSWORD_POLICY",
    });
  }
  await setStatus("disabled");
  assert.equal(await change(first, old, next, "disabled"), false);
  await setStatus("active");
  now += 30 * 60_000;
  assert.equal(await change(first, old, next, "expired"), false);
  now -= 30 * 60_000;
  assert.equal(await getCredential(), original);
  assert.deepEqual(await events(), []);

  const releaseArgon2 = Promise.withResolvers<void>();
  const limit = getArgon2Limiter();
  const occupied = Array.from({ length: 10 }, () => limit(() => releaseArgon2.promise));
  try {
    await assert.rejects(change(first, old, next, "saturated"), { code: "ARGON2_SATURATED" });
  } finally {
    releaseArgon2.resolve();
    await Promise.allSettled(occupied);
  }

  await failAudit(true);
  try {
    await assert.rejects(change(first, old, next, "rollback"), (error: unknown) => {
      assert(error instanceof Error);
      assert.equal(error.message, "PASSWORD_CHANGE_FAILED");
      assert.equal(error.cause, undefined);
      return true;
    });
  } finally {
    await failAudit(false);
  }
  assert.equal(await getCredential(), original);
  assert.equal((await activeSessions()).length, 2);
  assert.equal(await validate.validateSession(first), userId);
  assert.deepEqual(await events(), []);

  assert.equal(await change(first, old, next, "success"), true);
  assert.equal(await validate.validateSession(first), null);
  assert.equal(await remoteSessions.validateSession(second), null);
  assert.equal(await remoteSessions.validateSession(unrelated), outsider);
  assert.equal((await activeSessions()).length, 0);
  assert.equal(await change(first, next, third, "revoked"), false);
  assert.equal(await login(email, old, "old-password"), null);
  let token = await session(next, "new-password");

  // Pausar transacciones después de Argon2id sin simular escrituras de BD.
  function gateWriter(skip = 0) {
    const barrier = holdWrite(skip);
    return { barrier, database: pauseWrite(writer, barrier.gate) };
  }
  let paused = gateWriter(1);
  const staleChange = createPasswordChangeService(paused.database, env, clock)(
    token,
    next,
    old,
    "stale-change",
  );
  assert.equal(
    await interleave(paused.barrier, staleChange, async () => {
      assert.equal(await remoteChange(token, next, third, "winning-change"), true);
    }),
    false,
  );
  assert.equal((await activeSessions()).length, 0);
  token = await session(third, "winner-password");

  // IP, limpieza, reserva y finalización preceden la transacción de login.
  paused = gateWriter(4);
  const delayedLogin = await testLogin(paused.database, clock);
  assert.equal(
    await interleave(paused.barrier, delayedLogin(email, third, "stale-login"), async () => {
      assert.equal(await remoteChange(token, third, next, "change-beats-login"), true);
    }),
    null,
  );
  assert.equal((await activeSessions()).length, 0);

  async function duringVerification(requestId: string, intervene: () => Promise<void>) {
    const admitted = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const held = [limit(() => release.promise), limit(() => release.promise)];
    const parked = pauseWrite(
      writer,
      (connection) =>
        new Proxy(connection, {
          get(target, key, receiver) {
            if (key !== "transaction") return Reflect.get(target, key, receiver);
            return async (operation: Parameters<Database["transaction"]>[0]) => {
              const value = await target.transaction(operation);
              // Wait until the committed admission can queue its verification.
              void setImmediate().then(() => admitted.resolve());
              return value;
            };
          },
        }),
    );
    const pending = createPasswordChangeService(parked, env, clock)(token, next, third, requestId);
    try {
      await Promise.race([
        admitted.promise,
        pending.then(() => {
          throw new Error("El cambio terminó antes de encolar la verificación.");
        }),
      ]);
      for (let i = 0; i < 7; i++) held.push(limit(() => release.promise));
      let saturation: unknown;
      held.push(
        limit(async () => {}).catch((error: unknown) => {
          saturation = error;
        }),
      );
      await setImmediate();
      assert(saturation instanceof Argon2SaturatedError);
      await intervene();
    } finally {
      release.resolve();
      await Promise.allSettled(held);
      await pending;
    }
    assert.equal(await pending, false);
  }

  token = await session(next, "revocation-race");
  await duringVerification("revoked-during-change", async () => {
    assert.equal(await remoteSessions.logout(token, "concurrent-logout"), true);
  });
  token = await session(next, "disable-race");
  await duringVerification("disabled-during-change", async () => {
    await setStatus("disabled");
  });
  await setStatus("active");

  now += 60_000;
  const renew = holdWrite();
  const renewal = createSessionService(renew.gate(runtime), {}, clock).validateSession(token, true);
  assert.equal(
    await interleave(renew, renewal, async () => {
      assert.equal(await remoteChange(token, next, third, "change-beats-renewal"), true);
    }),
    null,
  );
  assert.equal(await remoteSessions.validateSession(token, true), null);
  assert.equal((await activeSessions()).length, 0);
  assert.equal(await remoteSessions.validateSession(unrelated), outsider);
  const logs = await events();
  assert.deepEqual(logs.map(({ requestId }) => requestId).sort(), [
    "change-beats-login",
    "change-beats-renewal",
    "success",
    "winning-change",
  ]);
  assert(logs.every(({ actorId }) => actorId === userId));
  const log = JSON.stringify(logs);
  for (const secret of [first, second, token, tokenDigest(token), original, old, next, third])
    assert(secret && !log.includes(secret));

  const quotaEnv = testLoginEnv;
  const localBudget = createPasswordChangeService(writer, quotaEnv, clock);
  const remoteBudget = createPasswordChangeService(remoteWriter, quotaEnv, clock);
  const counterKey = createHmac("sha256", Buffer.from(quotaEnv.LOGIN_ABUSE_HMAC_KEY, "hex"))
    .update("password-change-user:" + outsider)
    .digest("hex");
  const counter = async () =>
    (
      await owner
        .select()
        .from(loginAbuseCounters)
        .where(eq(loginAbuseCounters.keyDigest, counterKey))
    )[0];
  const detections = () =>
    owner
      .select()
      .from(auditLogSystem)
      .where(eq(auditLogSystem.event, "password_change_abuse_detected"));

  const attempts = await Promise.allSettled(
    Array.from({ length: 8 }, (_, index) =>
      (index % 2 ? localBudget : remoteBudget)(unrelated, "wrong", third, "quota-" + index),
    ),
  );
  assert.equal(
    attempts.filter((result) => result.status === "fulfilled" && result.value === false).length,
    5,
  );
  assert.equal(
    attempts.filter(
      (result) =>
        result.status === "rejected" && result.reason.message === "PASSWORD_CHANGE_RATE_LIMITED",
    ).length,
    3,
  );
  const full = await counter();
  assert.equal(full.hits, 5);
  const [detection] = await detections();
  assert.equal((await detections()).length, 1);
  assert.equal(detection.actorId, outsider);
  assert.match(detection.requestId, /^quota-[0-7]$/);

  const releaseQuotaTest = Promise.withResolvers<void>();
  const busy = Array.from({ length: 10 }, () => limit(() => releaseQuotaTest.promise));
  try {
    await assert.rejects(
      createPasswordChangeService(remoteWriter, quotaEnv, clock)(
        unrelated,
        old,
        third,
        "still-blocked",
      ),
      { message: "PASSWORD_CHANGE_RATE_LIMITED" },
    );
  } finally {
    releaseQuotaTest.resolve();
    await Promise.allSettled(busy);
  }
  assert.deepEqual(await counter(), full);
  const otherBudgets = createLoginAbuseService(remoteWriter, quotaEnv);
  assert.equal((await otherBudgets.consumeActivationIp("192.0.2.200")).accepted, true);
  assert.equal((await otherBudgets.consumeActivationValidationIp("192.0.2.200")).accepted, true);
  const independent = await session(third, "independent-account");
  assert.equal(await localBudget(independent, "wrong", next, "independent-quota"), false);
  assert.equal((await detections()).length, 1);

  await owner
    .update(loginAbuseCounters)
    .set({ expiresAtMs: 0 })
    .where(eq(loginAbuseCounters.keyDigest, counterKey));
  const single = createPasswordChangeService(
    writer,
    {
      ...quotaEnv,
      AUTH_PASSWORD_CHANGE_USER_REQUEST_LIMIT: "1",
      AUTH_PASSWORD_CHANGE_WINDOW_MINUTES: "1",
    },
    clock,
  );
  const expired = await counter();
  await failAudit(true, "password_change_abuse_detected");
  try {
    await assert.rejects(single(unrelated, old, third, "quota-rollback"), {
      message: "PASSWORD_CHANGE_FAILED",
    });
  } finally {
    await failAudit(false, "password_change_abuse_detected");
  }
  assert.deepEqual(await counter(), expired);
  assert.equal((await detections()).length, 1);
  assert.equal(await validate.validateSession(unrelated), outsider);
  assert.equal(await single(unrelated, old, third, "quota-new-window"), true);
  assert.equal(await remoteSessions.validateSession(unrelated), null);
  assert.equal((await counter()).hits, 1);
  assert.equal((await detections()).length, 2);
}
