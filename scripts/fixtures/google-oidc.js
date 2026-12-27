// Backend temporal migrado. Solo se simulan el token endpoint y las claves públicas.
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign } from "node:crypto";
import { existsSync } from "node:fs";
import { once } from "node:events";
import { URL } from "node:url";
import { eq } from "drizzle-orm";
import * as runtime from "./src/db/client.js";
import * as write from "./src/db/activation-write.js";
import { attempts, users } from "./src/db/schema.js";
import { authRoutes, initializeAuthHttp } from "./src/auth/http-runtime.js";
import { createSessionService } from "./src/auth/sessions.js";
import { hashPassword } from "./src/auth/password-crypto.js";
import { googleProvider } from "./src/auth/google.js";
import { issuer, externalIdentity } from "./src/auth/external-identity.js";

assert.equal(process.env.BRIXA_FIXTURE, "disposable");
const pg = !!runtime.pool;
const db = pg ? runtime.db : write.authDatabase(runtime.client);
const writer = pg ? db : write.sqliteActivationDatabase({ url: process.env.DATABASE_URL });
const origin = "https://app.example.test",
  clientId = "test.apps.googleusercontent.com";
const env = {
  AUTH_PUBLIC_ORIGIN: origin,
  AUTH_TRUSTED_PROXIES: "127.0.0.1",
  ACTIVATION_PAGE_URL: origin + "/activate",
  GOOGLE_CLIENT_ID: clientId,
  GOOGLE_CLIENT_SECRET: randomUUID(),
  LOGIN_ABUSE_HMAC_KEY: randomBytes(32).toString("hex"),
  LOGIN_IP_REQUEST_LIMIT: "100",
  AUTH_PASSWORD_CHANGE_USER_REQUEST_LIMIT: "20",
};
const id = randomUUID(),
  email = id + "@example.test",
  subject = randomUUID();
let password = randomUUID();
const local = createSessionService(db, env);
const identity = externalIdentity(db, env);
assert.throws(() => googleProvider(db, "http://localhost", env));
assert.throws(() => googleProvider(db, origin, {}));
if (pg) await (await import("./src/db/check-auth-privileges.js")).checkAuthPrivileges();
await db.insert(users).values({
  id,
  canonicalIdentifier: email,
  status: "active",
  passwordHash: await hashPassword(password),
  createdAt: new Date(),
  updatedAt: new Date(),
});
await initializeAuthHttp("cookie", "fixture", db, writer, env, undefined, true);
const server = authRoutes.listen(0, "127.0.0.1");
await once(server, "listening");
const base = "http://127.0.0.1:" + server.address().port;
const fetch = globalThis.fetch;
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const key = { ...publicKey.export({ format: "jwk" }), kid: "fixture", use: "sig", alg: "RS256" };
const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const codes = new Map();
let exchanges = 0;
globalThis.fetch = async (url, init) => {
  if (String(url) === "https://www.googleapis.com/oauth2/v3/certs")
    return globalThis.Response.json({ keys: [key] });
  assert.equal(String(url), "https://oauth2.googleapis.com/token");
  const body = init.body;
  const item = codes.get(body.get("code"));
  exchanges++;
  const { params, fault, hook } = item;
  if (hook) await hook();
  const pkce = createHash("sha256").update(body.get("code_verifier")).digest("base64url");
  if (pkce !== params.get("code_challenge") || fault === "pkce")
    return globalThis.Response.json({ error: "invalid_grant" }, { status: 400 });
  assert.equal(body.get("redirect_uri"), origin + "/api/auth/google/callback");
  assert(body.get("client_secret") === env.GOOGLE_CLIENT_SECRET);
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: issuer,
    sub: subject,
    iat: now,
    exp: now + 120,
    aud: clientId,
    nonce: params.get("nonce"),
    email,
    email_verified: true,
  };
  if (fault === "expired") claims.exp = now - 1;
  if (fault === "future") claims.iat = now + 120;
  if (["iss", "aud", "azp", "nonce", "sub"].includes(fault))
    claims[fault] = fault === "sub" ? "" : randomUUID();
  if (fault === "unknown") claims.sub = randomUUID();
  const input =
    encode({ alg: fault === "alg" ? "RS512" : "RS256", kid: "fixture" }) + "." + encode(claims);
  const signature = sign(fault === "alg" ? "sha512" : "sha256", Buffer.from(input), privateKey);
  if (fault === "signature") signature[0] ^= 1;
  return globalThis.Response.json({
    token_type: "Bearer",
    access_token: randomUUID(),
    id_token: input + "." + signature.toString("base64url"),
  });
};
const cookie = (response, name) =>
  response.headers
    .getSetCookie()
    .find((x) => x.startsWith("__Host-fixture" + name + "="))
    ?.split(";")[0];
function post(path, data, cookies = "", source = origin) {
  return fetch(base + path, {
    method: "POST",
    headers: {
      "X-Forwarded-Proto": "https",
      "X-Requested-With": "XMLHttpRequest",
      Origin: source,
      Cookie: cookies,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  });
}
async function start(session = "", fault = "", hook) {
  const res = await post(
    "/google/start",
    session ? { purpose: "link", password } : { purpose: "login" },
    session,
  );
  assert.equal(res.status, 200);
  const url = new URL((await res.json()).url);
  assert.equal(url.origin, issuer);
  const params = url.searchParams;
  assert.equal(params.get("scope"), "openid");
  assert.equal(params.get("code_challenge_method"), "S256");
  const code = randomUUID();
  codes.set(code, { params, fault, hook });
  const query = "?state=" + params.get("state") + "&code=" + code;
  const proof = cookie(res, "-oidc");
  assert(proof);
  return {
    query,
    proof,
    finish: (q = query, b = proof) =>
      post("/google/finish", { query: q }, [session, b].filter(Boolean).join("; ")),
  };
}
try {
  const response = await fetch(base + "/google/callback?code=example-private-code", {
    headers: { "X-Forwarded-Proto": "https" },
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  assert.equal(response.headers.get("cache-control"), "no-store");
  const html = await response.text();
  assert(
    !html.includes("example-private-code") && html.indexOf("replaceState") < html.indexOf("fetch("),
  );
  assert.equal(
    (await post("/google/start", { purpose: "login" }, "", "https://other.example.test")).status,
    403,
  );
  assert.equal((await post("/google/start", { purpose: "login", subject })).status, 400);
  const login = await post("/login", { email, password });
  const session = cookie(login, "");
  assert(session);
  const roleId = randomUUID();
  const rbac = existsSync("src/rbac");
  const actor = { userId: id, requestId: randomUUID() };
  if (rbac) {
    const { roles, userRoles, rolePermissions } = await import("./src/db/rbac-schema.js");
    if (pg)
      await runtime.pool.query("INSERT INTO rbac_roles (id,name) VALUES ($1,$2)", [roleId, roleId]);
    else await db.insert(roles).values({ id: roleId, name: roleId, isPrincipal: false });
    await db.insert(rolePermissions).values({ roleId, permissionId: "swagger.read" });
    if (pg)
      await runtime.pool.query("INSERT INTO rbac_user_roles (user_id,role_id) VALUES ($1,$2)", [
        id,
        roleId,
      ]);
    else await db.insert(userRoles).values({ roleId, userId: id, isPrincipal: false });
    const { hasPermission } = await import("./src/rbac/effective-permissions.js");
    assert(await hasPermission(db, actor, "swagger.read"));
  }
  const link = await start(session);
  assert.equal((await link.finish()).status, 200);
  assert.equal(await local.validateSession(session.split("=")[1]), null);
  for (const fault of [
    "signature",
    "alg",
    "iss",
    "aud",
    "azp",
    "nonce",
    "expired",
    "future",
    "sub",
    "pkce",
    "unknown",
  ]) {
    const before = exchanges;
    const rejected = await (await start("", fault)).finish();
    assert.equal(exchanges, before + 1, fault);
    assert.equal(rejected.status, 401, fault);
    assert(!cookie(rejected, ""));
    assert(!(await rejected.text()).includes(subject));
  }
  const other = await start();
  assert.equal(
    (
      await other.finish(
        other.query,
        "__Host-fixture-oidc=" + randomBytes(32).toString("base64url"),
      )
    ).status,
    401,
  );
  assert.equal((await other.finish(other.query.replace("state=", "state=x"))).status, 401);
  for (const suffix of [
    "&state=bad",
    "&code=duplicate",
    "&error=access_denied",
    "&redirect_uri=https://other.example.test",
  ]) {
    const item = await start();
    assert.equal((await item.finish(item.query + suffix)).status, 401);
  }
  const cancel = await start();
  assert.equal(
    (await cancel.finish(cancel.query.split("&")[0] + "&error=access_denied")).status,
    409,
  );
  assert.equal((await cancel.finish()).status, 401);
  const expired = await start();
  const hash = createHash("sha256").update(expired.proof.split("=")[1]).digest("hex");
  await db.delete(attempts).where(eq(attempts.browserHash, hash));
  await db.insert(attempts).values({
    browserHash: hash,
    stateHash: createHash("sha256").update(expired.query.split("&")[0].slice(7)).digest("hex"),
    expiresAt: new Date(0),
    purpose: "login",
    nonce: "expired",
  });
  const before = exchanges;
  assert.equal((await expired.finish()).status, 401);
  assert.equal(exchanges, before);
  const race = await start();
  const replies = await Promise.all([race.finish(), race.finish()]);
  assert.deepEqual(replies.map((r) => r.status).sort(), [204, 401]);
  assert.equal(exchanges, before + 1);
  const google = cookie(
    replies.find((r) => r.status === 204),
    "",
  );
  assert.equal(await local.validateSession(google.split("=")[1]), id);
  if (rbac) {
    const { userRoles } = await import("./src/db/rbac-schema.js");
    const { hasPermission } = await import("./src/rbac/effective-permissions.js");
    assert(await hasPermission(db, actor, "swagger.read"));
    await db.delete(userRoles).where(eq(userRoles.userId, id));
    assert(!(await hasPermission(db, actor, "swagger.read")));
  }
  const newPassword = randomUUID() + "A0!";
  assert.equal(
    (await post("/password", { currentPassword: password, newPassword }, google)).status,
    204,
  );
  password = newPassword;
  assert(await identity.linked(id));
  assert.equal(await local.validateSession(google.split("=")[1]), null);
  if (rbac) {
    const { updateLocalAccount } = await import("./src/auth/recover-admin.js");
    const reset = randomUUID() + "Aa1!";
    const during = await start("", "", async () => {
      const recover = (tx) => updateLocalAccount(tx, email, { password: reset }, randomUUID());
      const changed = pg
        ? await (
            await import("./src/db/bootstrap.js")
          ).withPostgresAdministrator(recover, {
            MIGRATION_DATABASE_URL: process.env.BRIXA_FIXTURE_OWNER,
          })
        : await recover(db);
      assert(changed);
    });
    assert.equal((await during.finish()).status, 401);
    assert(!(await identity.linked(id)));
    password = reset;
    const relink = await start("__Host-fixture=" + (await local.createSession(id)));
    assert.equal((await relink.finish()).status, 200);
  }
  const again = cookie(await (await start()).finish(), "");
  assert.equal((await post("/google/remove", { password }, again)).status, 204);
  assert.equal(await local.validateSession(again.split("=")[1]), null);
  assert.equal(await local.validateSession(google.split("=")[1]), null);
  const transient = await local.createSession(id);
  const waiting = await start("__Host-fixture=" + transient, "", () =>
    local.logout(transient, randomUUID()),
  );
  assert.equal((await waiting.finish()).status, 401);
  assert(!(await identity.linked(id)));
  const disable = await start("__Host-fixture=" + (await local.createSession(id)), "", async () => {
    await db.update(users).set({ status: "disabled" }).where(eq(users.id, id));
  });
  assert.equal((await disable.finish()).status, 401);
  assert(!(await identity.linked(id)));
  console.log("OK OIDC", pg ? "postgres" : "sqlite", exchanges, "token requests");
} finally {
  globalThis.fetch = fetch;
  server.close();
  if (pg) await runtime.pool.end();
  else runtime.client.close();
}
