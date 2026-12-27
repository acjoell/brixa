import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { step, encryptionKey, enrollment } from "./src/auth/totp-crypto.js";

// RFC 6238, apéndice B. SHA-1, últimos seis dígitos.
const seed = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
for (const [seconds, value] of [
  [59, "287082"],
  [1111111109, "081804"],
  [1111111111, "050471"],
  [1234567890, "005924"],
  [2000000000, "279037"],
  [20000000000, "353130"],
]) {
  const counter = Math.floor(seconds / 30);
  for (const delta of [-1, 0, 1])
    assert.equal(step(seed, value, -1, (seconds + delta * 30) * 1000), counter);
  assert.equal(step(seed, value, counter, seconds * 1000), null);
  assert.equal(step(seed, value, -1, (seconds + 60) * 1000), null);
}
assert.equal(step(seed, "81804", -1, 1111111109000), null);
const make = () => encryptionKey({ AUTH_TOTP_ENCRYPTION_KEY: randomBytes(32).toString("hex") });
assert.throws(() => encryptionKey({}));
assert.throws(() => encryptionKey({ AUTH_TOTP_ENCRYPTION_KEY: "short" }));
const key = make(),
  { seed: secret } = enrollment("test"),
  cipher = key.seal("user", "v1", secret);
assert(!cipher.includes(secret));
assert(cipher !== key.seal("user", "v1", secret));
assert(key.open("user", "v1", cipher) === secret);
assert.throws(() => make().open("user", "v1", cipher));
assert.throws(() => key.open("user", "v2", cipher));
assert.throws(() => key.open("other", "v1", cipher));
console.log("OK TOTP RFC, replay, clave y cifrado autenticado");
