// Backend JS SQLite desechable, recién migrado.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { client, db } from "./src/db/client.js";
import { users } from "./src/db/schema.js";
import { factors } from "./src/db/totp-schema.js";
import { encryptionKey, enrollment } from "./src/auth/totp-crypto.js";
import { hashPassword } from "./src/auth/password-crypto.js";

assert.equal(process.env.BRIXA_FIXTURE, "disposable");
const userId = randomUUID(),
  version = randomUUID(),
  email = userId + "@example.test";
const { seed } = enrollment(email);
const key = () => randomBytes(32).toString("hex");
const from = key(),
  to = key();
const cipher = (value) => encryptionKey({ AUTH_TOTP_ENCRYPTION_KEY: value });
const rotate = (current, next) =>
  spawnSync(process.execPath, ["src/auth/rotate-totp.js"], {
    env: { ...process.env, AUTH_TOTP_ENCRYPTION_KEY: current, AUTH_TOTP_NEXT_KEY: next },
  }).status;
try {
  assert.equal((await db.select().from(factors)).length, 0);
  await db.insert(users).values({
    id: userId,
    canonicalIdentifier: email,
    passwordHash: await hashPassword(randomUUID()),
    status: "active",
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  await db.insert(factors).values({
    userId,
    version,
    keyId: cipher(from).id,
    sealed: cipher(from).seal(userId, version, seed),
    lastStep: 1,
  });
  assert.equal(rotate(from, to), 0);
  assert.equal(rotate(from, to), 1);
  assert.equal(rotate(to, from), 0);
  const [row] = await db.select().from(factors);
  assert(row.keyId === cipher(from).id && cipher(from).open(userId, version, row.sealed) === seed);
  assert.equal(
    client
      .prepare("SELECT count(*) AS n FROM audit_log_system WHERE event='totp_key_rotated'")
      .get().n,
    2,
  );
  console.log("OK rotation, key mismatch, rollback and seed preservation");
} finally {
  client.close();
}
