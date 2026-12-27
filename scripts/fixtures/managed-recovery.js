// Proyecto temporal migrado con principal inicial. Nunca imprimir los enlaces.
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import * as runtime from "./src/db/client.js";
import * as write from "./src/db/activation-write.js";
import { initialAdministrator, users, activationTokens } from "./src/db/schema.js";
import { managedRecovery } from "./src/auth/managed-recovery.js";
import { createLoginAbuseService } from "./src/auth/login-abuse.js";
import { createSessionService } from "./src/auth/sessions.js";
import { hashPassword } from "./src/auth/password-crypto.js";
import { activationTokenDigest } from "./src/auth/activation-token.js";
import { createAccountActivationService } from "./src/auth/activate-account.js";
assert.equal(process.env.BRIXA_FIXTURE, "disposable");
const pg = !!runtime.pool,
  db = pg ? runtime.db : write.authDatabase(runtime.client);
const writer = pg ? db : write.sqliteActivationDatabase({ url: process.env.DATABASE_URL });
if (pg) await (await import("./src/db/check-auth-privileges.js")).checkAuthPrivileges();
const [{ userId: principal }] = await db.select().from(initialAdministrator);
const password = process.env.TEST_PASS;
assert.ok(password);
const id = randomUUID(),
  now = new Date(),
  env = { LOGIN_ABUSE_HMAC_KEY: randomBytes(32).toString("hex") };
await db.insert(users).values({
  id,
  canonicalIdentifier: id + "@example.test",
  status: "active",
  passwordHash: await hashPassword(password),
  createdAt: now,
  updatedAt: now,
});
await assert.rejects(
  async () => await db.update(users).set({ passwordHash: null }).where(eq(users.id, id)),
);
const sessions = createSessionService(db, env);
const admin = await sessions.createSession(principal),
  local = await sessions.createSession(id);
const create = () => managedRecovery(db, createLoginAbuseService(writer, env), env);
const recovery = create();
const issue = (request = randomUUID()) => recovery.issue(principal, admin, id, password, request);
assert.equal(await recovery.issue(id, local, principal, password, randomUUID()), null);
assert.equal(await recovery.issue(principal, admin, principal, password, randomUUID()), null);
assert.equal(await recovery.issue(principal, admin, id, randomUUID(), randomUUID()), null);
await assert.rejects(issue("!"));
assert.equal(await sessions.validateSession(local), id);
const first = await issue();
assert.ok(first);
assert.equal(await sessions.validateSession(local), null);
const read = async () => (await db.select().from(users).where(eq(users.id, id)))[0];
assert.equal((await read()).status, "pending_recovery");
assert.equal((await read()).passwordHash, null);
assert.equal(
  await createAccountActivationService(writer)(first.token, password, randomUUID()),
  false,
);
await db
  .update(activationTokens)
  .set({ issuedAt: new Date(Date.now() - 901000), expiresAt: new Date(Date.now() - 1000) })
  .where(eq(activationTokens.tokenDigest, activationTokenDigest(first.token)));
const consume = (link, request = randomUUID()) => recovery.complete(link.token, password, request);
assert.equal(await consume(first), false);
const fresh = () =>
  managedRecovery(
    db,
    createLoginAbuseService(writer, { LOGIN_ABUSE_HMAC_KEY: randomBytes(32).toString("hex") }),
    env,
  ).issue(principal, admin, id, password, randomUUID());
const second = await fresh(),
  third = await fresh();
assert.equal(await consume(second), false);
await assert.rejects(consume(third, "!"));
assert.equal((await read()).status, "pending_recovery");
assert.deepEqual((await Promise.all([consume(third), consume(third)])).sort(), [false, true]);
assert.equal((await read()).status, "active");
assert.equal(await consume(third), false);
await db.update(users).set({ status: "disabled" }).where(eq(users.id, id));
assert.equal(await fresh(), null);
if (pg) await runtime.pool.end();
else {
  assert.deepEqual(runtime.client.pragma("foreign_key_check"), []);
  runtime.client.close();
}
console.log("managed recovery OK");
