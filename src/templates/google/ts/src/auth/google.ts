import { createHash } from "node:crypto";
import { URL, URLSearchParams } from "node:url";
import { and, eq, inArray, lte } from "drizzle-orm";
import * as oidc from "openid-client";
import { z } from "zod";
import { attempts } from "../db/google-schema.js";
import type { AuthDatabase } from "../db/session-write.js";
import { issuer } from "./external-identity.js";

export const lifetime = 300_000;
const digest = (text: string) => createHash("sha256").update(text).digest("hex");
const credentials = z.object({
  GOOGLE_CLIENT_ID: z.string().regex(/^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/),
  GOOGLE_CLIENT_SECRET: z.string().regex(/^[!-~]+$/),
});
type Proof = { userId: string; sessionHash: string };

export function googleProvider(db: AuthDatabase, origin: string, env: NodeJS.ProcessEnv) {
  const settings = credentials.safeParse(env);
  if (!settings.success || !origin.startsWith("https://") || new URL(origin).origin !== origin)
    throw new Error(
      "Google requiere GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET y AUTH_PUBLIC_ORIGIN HTTPS.",
    );
  const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: secret } = settings.data;
  const callback = origin + "/api/auth/google/callback";
  // Metadatos fijos del único emisor admitido. No se aceptan URLs del cliente.
  const config = new oidc.Configuration(
    {
      issuer,
      authorization_endpoint: issuer + "/o/oauth2/v2/auth",
      token_endpoint: "https://oauth2.googleapis.com/token",
      jwks_uri: "https://www.googleapis.com/oauth2/v3/certs",
      id_token_signing_alg_values_supported: ["RS256"],
    },
    clientId,
    { client_secret: secret, id_token_signed_response_alg: "RS256", [oidc.clockTolerance]: 0 },
    oidc.ClientSecretPost(secret),
  );
  config.timeout = 10;
  oidc.enableNonRepudiationChecks(config);

  async function start(
    proof: Proof | null,
    previous: string | undefined,
    purpose: "login" | "link" | "enroll" | "first" = proof ? "link" : "login",
    invitation?: { userId: string; linkDigest: string },
  ) {
    const state = oidc.randomState(),
      nonce = oidc.randomNonce(),
      verifier = oidc.randomPKCECodeVerifier();
    const url = oidc.buildAuthorizationUrl(config, {
      response_type: "code",
      redirect_uri: callback,
      scope: purpose === "enroll" ? "openid email" : "openid",
      state,
      nonce,
      code_challenge_method: "S256",
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      prompt: "select_account",
    });
    await db.transaction(async (tx) => {
      const expired = tx
        .select({ key: attempts.stateHash })
        .from(attempts)
        .where(lte(attempts.expiresAt, new Date()))
        .orderBy(attempts.expiresAt)
        .limit(32);
      await tx.delete(attempts).where(inArray(attempts.stateHash, expired));
      if (previous) await tx.delete(attempts).where(eq(attempts.browserHash, digest(previous)));
      await tx.insert(attempts).values({
        stateHash: digest(state),
        browserHash: digest(verifier),
        nonce,
        purpose,
        linkDigest: invitation?.linkDigest,
        userId: proof?.userId ?? invitation?.userId,
        sessionHash: proof?.sessionHash,
        expiresAt: new Date(Date.now() + lifetime),
      });
    });
    return { url: url.href, verifier };
  }

  async function consume(query: string, verifier: string) {
    const params = new URLSearchParams(query);
    const state = params.get("state");
    if (!state || params.getAll("state").length !== 1) return null;
    // Consumir antes de la red. Un error o timeout obliga a iniciar otro intento.
    const [attempt] = await db.transaction(
      async (tx) =>
        await tx
          .delete(attempts)
          .where(
            and(eq(attempts.stateHash, digest(state)), eq(attempts.browserHash, digest(verifier))),
          )
          .returning(),
    );
    if (!attempt || attempt.purpose === "verified" || attempt.expiresAt.getTime() <= Date.now())
      return null;
    const allowed = [
      "state",
      "code",
      "iss",
      "scope",
      "authuser",
      "prompt",
      "hd",
      "error",
      "error_description",
      "error_uri",
    ];
    for (const key of params.keys())
      if (!allowed.includes(key) || params.getAll(key).length !== 1) return null;
    if (params.has("iss") && params.get("iss") !== issuer) return null;
    if (params.has("error"))
      return !params.has("code") && params.get("error") === "access_denied" ? "cancelled" : null;
    if (!params.get("code") || params.has("error_description") || params.has("error_uri"))
      return null;
    const url = new URL(callback);
    url.search = params.toString();
    return {
      attempt,
      async exchange() {
        const result = await oidc.authorizationCodeGrant(config, url, {
          expectedState: state,
          expectedNonce: attempt.nonce,
          pkceCodeVerifier: verifier,
          idTokenExpected: true,
        });
        const claims = result.claims();
        const now = Date.now() / 1000;
        if (
          !claims ||
          claims.iss !== issuer ||
          claims.aud !== clientId ||
          (claims.azp !== undefined && claims.azp !== clientId) ||
          claims.nonce !== attempt.nonce ||
          claims.exp <= now ||
          claims.iat > now + 30 ||
          claims.iat < now - lifetime / 1000 - 30 ||
          typeof claims.sub !== "string" ||
          !/^[!-~]{1,255}$/.test(claims.sub)
        )
          throw new Error("OIDC_INVALID_IDENTITY");
        return claims;
      },
    };
  }
  async function receipt(attempt: typeof attempts.$inferSelect) {
    const value = oidc.randomState();
    await db.transaction(async (tx) => {
      await tx.insert(attempts).values({
        ...attempt,
        stateHash: digest(value),
        browserHash: digest(value),
        purpose: "verified",
      });
    });
    return value;
  }
  async function redeem(value: string) {
    const [row] = await db.transaction(
      async (tx) =>
        await tx
          .delete(attempts)
          .where(and(eq(attempts.purpose, "verified"), eq(attempts.browserHash, digest(value))))
          .returning(),
    );
    return row && row.expiresAt.getTime() > Date.now() ? row : null;
  }
  return { start, consume, receipt, redeem };
}
