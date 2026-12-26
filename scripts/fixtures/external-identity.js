// Copiar a la raíz de un backend Google desechable ya migrado. Nunca usar datos reales.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { eq } from "drizzle-orm";
import { externalIdentity } from "./src/auth/external-identity.js";
import { bootstrapInitialAdministrator } from "./src/auth/bootstrap.js";
import { hashPassword } from "./src/auth/password-crypto.js";
import { createSessionService } from "./src/auth/sessions.js";
import { users, initialAdministrator } from "./src/db/schema.js";
import * as runtime from "./src/db/client.js";
import * as write from "./src/db/activation-write.js";

assert.equal(process.env.BRIXA_FIXTURE, "disposable");
const pg = !!runtime.pool;
const db = pg ? runtime.db : write.authDatabase(runtime.client);
const admin = pg
  ? (op) =>
      import("./src/db/bootstrap.js").then((m) =>
        m.withPostgresAdministrator(op, {
          MIGRATION_DATABASE_URL: process.env.BRIXA_FIXTURE_OWNER,
        }),
      )
  : (op) => op(db);
const sessions = createSessionService(db);
const service = externalIdentity(db);
const password = randomUUID(),
  passwordHash = await hashPassword(password);
const deadline = () => Date.now() + 300000;
const newUser = async () => {
  const id = randomUUID(),
    canonicalIdentifier = id + "@example.test";
  await db
    .insert(users)
    .values({
      id,
      canonicalIdentifier,
      status: "active",
      passwordHash,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  return id;
};
const authenticate = async (id) => service.current(await sessions.createSession(id));
try {
  if (pg) await (await import("./src/db/check-auth-privileges.js")).checkAuthPrivileges();
  const [existing] = await db.select().from(initialAdministrator);
  const principal =
    existing ??
    (await admin((tx) =>
      bootstrapInitialAdministrator(tx, { email: "principal@example.test", password }),
    ));
  assert.equal(await authenticate(principal.userId), null);
  const a = await newUser(),
    b = await newUser();
  await assert.rejects(
    async () => await db.update(users).set({ passwordHash: null }).where(eq(users.id, a)),
  );
  const proof = await authenticate(a);
  assert(await service.reauthenticate(proof, password));
  assert(!(await service.reauthenticate(proof, randomUUID())));
  await assert.rejects(service.change(proof, "rollback", "", deadline()));
  assert(!(await service.linked(a)));
  const subject = randomUUID();
  const both = await Promise.allSettled(
    [proof, await authenticate(b)].map((p) => service.change(p, subject, randomUUID(), deadline())),
  );
  assert.equal(both.filter((r) => r.status === "fulfilled").length, 1);
  const winner = both[0].status === "fulfilled" ? a : b;
  await assert.rejects(service.login(winner + "@example.test", randomUUID(), deadline()));
  const token = await service.login(subject, randomUUID(), deadline());
  assert.equal(await sessions.validateSession(token), winner);
  const current = await service.current(token);
  assert.equal(await service.change(current, subject, randomUUID(), deadline()), false);
  await assert.rejects(service.change(current, randomUUID(), randomUUID(), deadline()));
  await assert.rejects(service.change(current, null, randomUUID(), 0));
  assert(await service.change(current, null, randomUUID(), deadline()));
  assert.equal(await sessions.validateSession(token), null);
  await assert.rejects(service.change(current, subject, randomUUID(), deadline()));
  await assert.rejects(service.login(subject, randomUUID(), deadline()));
  const waiting = await authenticate(a);
  await db.update(users).set({ status: "disabled" }).where(eq(users.id, a));
  await assert.rejects(service.change(waiting, subject, randomUUID(), deadline()));
  if (existsSync("src/rbac")) {
    const { updateLocalAccount } = await import("./src/auth/recover-admin.js");
    let email = b + "@example.test";
    for (const change of [{ password: randomUUID() }, { email: randomUUID() + "@example.test" }]) {
      await service.change(await authenticate(b), subject, randomUUID(), deadline());
      const pending = await authenticate(b);
      assert(await admin((tx) => updateLocalAccount(tx, email, change, randomUUID())));
      assert(!(await service.linked(b)));
      await assert.rejects(service.change(pending, subject, randomUUID(), deadline()));
    }
  }
  if (!pg) {
    for (const sql of [
      "DELETE FROM audit_log_system",
      "UPDATE audit_log_system SET event='logout'",
      "INSERT OR REPLACE INTO audit_log_system SELECT * FROM audit_log_system LIMIT 1",
    ])
      assert.throws(() => runtime.client.exec(sql), /append-only/);
  }
  console.log("OK identity", pg ? "postgres" : "sqlite", existsSync("src/rbac") ? "RBAC" : "Auth");
} finally {
  if (pg) await runtime.pool.end();
  else runtime.client.close();
}
