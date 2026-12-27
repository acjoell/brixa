import { Buffer } from "node:buffer";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { Secret, TOTP } from "otpauth";

export const hash = (input: string) => createHash("sha256").update(input).digest("hex");

export function encryptionKey(env: NodeJS.ProcessEnv) {
  const value = env.AUTH_TOTP_ENCRYPTION_KEY;
  if (
    !value ||
    !/^[a-f0-9]{64}$/.test(value) ||
    value === env.LOGIN_ABUSE_HMAC_KEY ||
    value === env.GOOGLE_CLIENT_SECRET
  )
    throw Error("AUTH_TOTP_ENCRYPTION_KEY ausente o inválida.");
  const key = Buffer.from(value, "hex");
  const id = hash(value);
  function aad(user: string, version: string) {
    return Buffer.from(JSON.stringify(["BRIXA-TOTP", id, user, version]));
  }
  return {
    id,
    seal(user: string, version: string, seed: string) {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      cipher.setAAD(aad(user, version));
      const body = Buffer.concat([cipher.update(seed, "ascii"), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
    },
    open(user: string, version: string, sealed: string) {
      try {
        const buf = Buffer.from(sealed, "base64url");
        const decipher = createDecipheriv("aes-256-gcm", key, buf.subarray(0, 12));
        decipher.setAAD(aad(user, version));
        decipher.setAuthTag(buf.subarray(12, 28));
        return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString(
          "ascii",
        );
      } catch {
        throw Error("No se pudo autenticar el secreto TOTP.");
      }
    },
  };
}

function authenticator(seed: string, label: string) {
  return new TOTP({
    issuer: "Brixa",
    label,
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret: Secret.fromBase32(seed),
  });
}

export function enrollment(label: string) {
  const seed = new Secret({ size: 20 }).base32;
  return { seed, uri: authenticator(seed, label).toString() };
}

export function step(seed: string, token: string, last: number, timestamp = Date.now()) {
  if (!/^[0-9]{6}$/.test(token)) return null;
  const delta = authenticator(seed, "Brixa").validate({
    token,
    timestamp,
    window: 1,
    afterCounter: last,
  });
  return delta === null ? null : Math.floor(timestamp / 30000) + delta;
}
