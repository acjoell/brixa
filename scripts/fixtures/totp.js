// Solo proyecto generado y base temporal migrada.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { TOTP } from "otpauth";
import { eq } from "drizzle-orm";
import * as runtime from "./src/db/client.js";
import * as write from "./src/db/activation-write.js";
import { users } from "./src/db/schema.js";
import { factors, challenges } from "./src/db/totp-schema.js";
import { authRoutes, initializeAuthHttp } from "./src/auth/http-runtime.js";
import { hashPassword } from "./src/auth/password-crypto.js";
import { createSessionService, revokeUserSessions } from "./src/auth/sessions.js";

assert.equal(process.env.BRIXA_FIXTURE, "disposable");
const pg = !!runtime.pool,
  mode = pg ? "cookie" : "bearer";
const db = pg ? runtime.db : write.authDatabase(runtime.client);
const writer = pg ? db : write.sqliteActivationDatabase({ url: process.env.DATABASE_URL });
if (pg) await (await import("./src/db/check-auth-privileges.js")).checkAuthPrivileges();
const origin = "https://app.example.test";
const env = {
  AUTH_PUBLIC_ORIGIN: origin,
  AUTH_TRUSTED_PROXIES: "127.0.0.1",
  ACTIVATION_PAGE_URL: origin + "/activate",
  LOGIN_ABUSE_HMAC_KEY: randomBytes(32).toString("hex"),
  AUTH_TOTP_ENCRYPTION_KEY: process.env.AUTH_TOTP_ENCRYPTION_KEY ?? randomBytes(32).toString("hex"),
  LOGIN_IP_REQUEST_LIMIT: "200",
};
await initializeAuthHttp(mode, "test", db, writer, env);
const sessions = createSessionService(db, env);
const server = authRoutes.listen(0, "127.0.0.1");
await once(server, "listening");
const url = "http://127.0.0.1:" + server.address().port;
const raw = Date.now;
let at = raw();
Date.now = () => at;
const tick = () => {
  at += 30000;
};
const otp = (secret, offset = 0) =>
  new TOTP({ secret }).generate({ timestamp: at + 30000 * offset });
async function request(body, access = "", challenge = "", path = "/totp") {
  const headers = {
    "Content-Type": "application/json",
    "X-Forwarded-Proto": "https",
    "X-Requested-With": "XMLHttpRequest",
    Origin: origin,
  };
  if (pg)
    headers.Cookie = [
      access && "__Host-test=" + access,
      challenge && "__Host-test-totp=" + challenge,
    ]
      .filter(Boolean)
      .join("; ");
  else if (access) headers.Authorization = "Bearer " + access;
  const response = await fetch(url + path, {
    method: "POST",
    headers,
    body: JSON.stringify({ ...body, ...(!pg && challenge ? { challenge } : {}) }),
  });
  const data = response.headers.get("content-type")?.includes("application/json")
    ? await response.json()
    : {};
  const value = (name) =>
    response.headers
      .getSetCookie()
      .find((x) => x.startsWith(name + "="))
      ?.split(";")[0]
      .slice(name.length + 1);
  return {
    ...data,
    status: response.status,
    token: data.token || value("__Host-test"),
    challenge: data.challenge || value("__Host-test-totp"),
  };
}
const valid = pg ? 204 : 200;
async function account(checkInvalid = true) {
  const id = randomUUID(),
    email = id + "@example.test",
    password = randomUUID();
  await db.insert(users).values({
    id,
    canonicalIdentifier: email,
    passwordHash: await hashPassword(password),
    status: "active",
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  const login = () => request({ email, password }, "", "", "/login");
  const local = await login();
  assert.equal(local.status, valid);
  const manage = (action, token, code) =>
    request({ password, confirmed: true, action, code }, token);
  const begin = await manage("setup", local.token);
  assert.equal(begin.status, 202);
  assert(!(await db.select().from(factors).where(eq(factors.userId, id))).length);
  const confirm = (code) => request({ action: "confirm", code }, local.token, begin.challenge);
  if (checkInvalid) assert.equal((await confirm(otp(begin.seed, -3))).status, 401);
  const done = await confirm(otp(begin.seed));
  assert.equal(done.status, 200);
  assert(!(await sessions.validateSession(local.token)));
  const [current] = await db.select().from(factors).where(eq(factors.userId, id));
  assert(current.sealed && !current.sealed.includes(begin.seed));
  return { id, login, seed: begin.seed, manage, password, codes: done.codes };
}
const verify = (proof, code) => request({ action: "verify", code }, "", proof.challenge);
try {
  if (!pg) {
    const checked = await account(false);
    tick();
    const challenge = await checked.login();
    runtime.client.exec(
      "CREATE TRIGGER fixture_fail BEFORE INSERT ON audit_log_system WHEN NEW.event='login_succeeded' BEGIN SELECT RAISE(ABORT,'fixture'); END",
    );
    try {
      assert.equal((await verify(challenge, otp(checked.seed))).status, 500);
    } finally {
      runtime.client.exec("DROP TRIGGER fixture_fail");
    }
    assert.equal((await verify(challenge, otp(checked.seed))).status, valid);
    const pending = await checked.login();
    await db.update(users).set({ status: "disabled" }).where(eq(users.id, checked.id));
    tick();
    assert.equal((await verify(pending, otp(checked.seed))).status, 401);
    console.log("OK audit rollback and disabled account");
  }
  const a = await account();
  const proof = await a.login();
  assert.equal(proof.status, 202);
  assert(!proof.token && proof.challenge && !(await sessions.validateSession(proof.challenge)));
  assert.equal((await verify(proof, otp(a.seed))).status, 401);
  tick();
  const other = await a.login();
  const race = await Promise.all([verify(proof, otp(a.seed)), verify(other, otp(a.seed))]);
  assert.deepEqual(race.map((x) => x.status).sort(), [valid, 401]);
  const token = race.find((x) => x.token).token;
  assert((await sessions.validateSession(token)) === a.id);
  tick();
  assert.equal(
    (
      await request(
        { action: "disable", confirmed: true, password: "wrong", code: otp(a.seed) },
        token,
      )
    ).status,
    403,
  );
  const replacement = await a.manage("replace", token, otp(a.seed));
  assert.equal(replacement.status, 202);
  assert.equal(
    (
      await request(
        { action: "confirm", code: otp(replacement.seed) },
        token,
        replacement.challenge,
      )
    ).status,
    200,
  );
  assert(!(await sessions.validateSession(token)));
  tick();
  const next = await verify(await a.login(), otp(replacement.seed));
  assert.equal(next.status, valid);
  tick();
  assert.equal((await a.manage("disable", next.token, otp(replacement.seed))).status, 403);
  const off = await account();
  tick();
  const active = await verify(await off.login(), otp(off.seed));
  tick();
  assert.equal((await off.manage("disable", active.token, otp(off.seed))).status, 204);
  assert.equal((await off.login()).status, valid);
  const b = await account();
  const limit = await b.login();
  for (let i = 0; i < 5; i++) assert.equal((await verify(limit, "bad")).status, 401);
  tick();
  assert.equal((await verify(limit, otp(b.seed))).status, 401);
  const fresh = await b.login();
  await db.transaction((tx) => revokeUserSessions(tx, b.id, new Date()));
  assert.equal((await verify(fresh, otp(b.seed))).status, 401);
  const exp = await b.login();
  await db.update(challenges).set({ expires: 0 }).where(eq(challenges.userId, b.id));
  assert.equal((await verify(exp, otp(b.seed))).status, 401);
  const lost = await account(false);
  assert.equal(new Set(lost.codes).size, 10);
  const restore = (proof, code) => request({ action: "restore", code }, "", proof.challenge);
  const first = await lost.login(),
    second = await lost.login();
  assert.equal((await restore(first, "bad")).status, 401);
  const attempts = await Promise.all([
    restore(first, lost.codes[0]),
    restore(second, lost.codes[0]),
  ]);
  assert.deepEqual(attempts.map((x) => x.status).sort(), [202, 401]);
  const pending = attempts.find((x) => x.seed);
  assert(!pending.token);
  const renewed = await request(
    { action: "confirm", code: otp(pending.seed) },
    "",
    pending.challenge,
  );
  assert.equal(renewed.status, 200);
  assert(!renewed.token && renewed.codes.length === 10);
  const after = await lost.login();
  assert.equal((await restore(after, lost.codes[0])).status, 401);
  tick();
  const back = await verify(after, otp(pending.seed));
  assert.equal(back.status, valid);
  tick();
  const batch = await lost.manage("regenerate", back.token, otp(pending.seed));
  assert.equal(batch.status, 200);
  assert(!(await sessions.validateSession(back.token)));
  assert.equal((await restore(await lost.login(), renewed.codes[0])).status, 401);
  console.log("OK backups, concurrent recovery and rotation");
  console.log("OK", mode, "setup, replay, race, replacement, disable, budget, revoke, expiry");
} finally {
  Date.now = raw;
  server.close();
  if (pg) await runtime.pool.end();
  else runtime.client.close();
}
