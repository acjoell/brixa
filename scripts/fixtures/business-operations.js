// Copiar al backend desechable tras declarar business.demo.saved y migrar (D-135).
import { URL } from "node:url";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { eq } from "drizzle-orm";
import {
  executeSensitiveOperation,
  initializeAuthHttp,
  requireAuth,
} from "./src/auth/http-runtime.js";
import { businessCatalog } from "./src/auth/business-events.js";
import { createSessionService, tokenDigest } from "./src/auth/sessions.js";
import { auditLogSystem, sessions, users } from "./src/db/schema.js";

import * as schema from "./src/db/schema.js";
import { existsSync } from "node:fs";
import { setImmediate, setTimeout as pause } from "node:timers/promises";
const event = "business.demo.saved";
const origin = "https://app.example.test";

async function checkBusinessOperations(owner, db, writer, permission, prepareGrant, checkLock) {
  for (const names of [[event, event], ["logout"], ["business.x.'"], ["business.demo"]])
    assert.throws(() => businessCatalog([names], []));
  assert.throws(() => businessCatalog([[event]], [event]));
  assert.deepEqual(businessCatalog([], [event]).current, []);

  const userId = randomUUID();
  const account = (id) => ({
    id,
    canonicalIdentifier: id,
    status: "active",
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  await owner.insert(users).values(account(userId));
  const grant = permission && (await prepareGrant(userId));
  const service = createSessionService(db);
  for (const mode of ["cookie", "bearer"]) {
    const resourceId = randomUUID();
    const rows = () =>
      owner.select().from(auditLogSystem).where(eq(auditLogSystem.resourceId, resourceId));
    const resource = () => owner.select().from(users).where(eq(users.id, resourceId));
    const run = (req, callback, id = permission) => executeSensitiveOperation(req, id, callback);
    const never = () => assert.fail("callback no autorizado");
    assert.equal((await run({ auth: { userId } }, never)).status, 401);
    await initializeAuthHttp(mode, "proof", db, writer, {
      AUTH_PUBLIC_ORIGIN: origin,
      ACTIVATION_PAGE_URL: origin + "/activate",
      AUTH_TRUSTED_PROXIES: "127.0.0.1",
      LOGIN_ABUSE_HMAC_KEY: randomBytes(32).toString("hex"),
    });
    // Barrera explícita entre los guards y el comienzo de la escritura.
    async function authenticate() {
      const token = await service.createSession(userId);
      const req = {
        method: "POST",
        socket: { remoteAddress: "127.0.0.1" },
        headersDistinct: {
          "x-forwarded-proto": ["https"],
          origin: [origin],
          "x-requested-with": ["XMLHttpRequest"],
          "x-request-id": ["fake"],
          ...(mode === "cookie"
            ? { cookie: ["__Host-proof=" + token] }
            : { authorization: ["Bearer " + token] }),
        },
      };
      const res = new EventEmitter();
      res.set = (key, value) => {
        res[key] = value;
        return res;
      };
      res.get = (key) => res[key];
      res.status = (status) => assert.fail(String(status));
      await new Promise((resolve) => requireAuth()(req, res, resolve));
      if (permission) {
        const { requirePermission } = await import("./src/rbac/require-permission.js");
        await new Promise((resolve) => requirePermission(db, permission)(req, res, resolve));
      }
      return { req, token, requestId: res["X-Request-Id"] };
    }
    const { req, requestId, token } = await authenticate();
    assert.notEqual(requestId, "fake");
    assert.equal((await run(req, never, "unknown.write")).status, 403);
    req.auth = { userId };
    assert.equal((await run(req, never)).status, 401);
    const stale = await authenticate();
    await service.revokeSession(stale.token);
    assert.equal((await run(stale.req, never)).status, 401);
    const expired = await authenticate();
    await owner
      .update(sessions)
      .set({ idleExpiresAt: new Date(0) })
      .where(eq(sessions.sessionTokenHash, tokenDigest(expired.token)));
    assert.equal((await run(expired.req, never)).status, 401);
    const disabled = await authenticate();
    await owner.update(users).set({ status: "disabled" }).where(eq(users.id, userId));
    assert.equal((await run(disabled.req, never)).status, 401);
    await owner.update(users).set({ status: "active" }).where(eq(users.id, userId));
    if (grant) {
      const revoked = await authenticate();
      await grant(false);
      assert.equal((await run(revoked.req, never)).status, 403);
      await grant(true);
      const first = await authenticate();
      let removal;
      const ordered = await run(first.req, async () => {
        removal = grant(false);
        await checkLock();
      });
      assert.equal(ordered.status, 200);
      await removal;
      assert.equal((await run(first.req, never)).status, 403);
      await grant(true);
    }
    const valid = await authenticate();
    const insert = async ({ tx }) => tx.insert(users).values(account(resourceId));
    for (const [name, id] of [
      ["logout", resourceId],
      ["business.demo.missing", resourceId],
      [event, "invalid"],
    ]) {
      await assert.rejects(
        run(valid.req, async (ctx) => {
          await insert(ctx);
          await ctx.recordBusinessAudit(name, id);
        }),
        /SENSITIVE_OPERATION_FAILED/,
      );
      assert.deepEqual(await resource(), []);
    }
    await assert.rejects(
      run(valid.req, async (ctx) => {
        await ctx.recordBusinessAudit(event, resourceId);
        await insert(ctx);
        await insert(ctx);
      }),
      /SENSITIVE_OPERATION_FAILED/,
    );
    assert.deepEqual(await resource(), []);
    assert.deepEqual(await rows(), []);
    let logout;
    const result = await run(valid.req, async (ctx) => {
      assert.deepEqual(ctx.actor, { userId, requestId: valid.requestId });
      assert(Object.isFrozen(ctx.actor));
      await insert(ctx);
      await ctx.recordBusinessAudit(event, resourceId, { actorId: null, requestId: "fake" });
      logout = service.logout(valid.token, randomUUID());
      await checkLock();
      return resourceId;
    });
    assert.deepEqual(result, { status: 200, value: resourceId });
    assert.equal(await logout, true);
    assert.equal((await run(valid.req, never)).status, 401);
    assert.equal((await resource()).length, 1);
    const retry = await authenticate();
    await run(retry.req, async ({ tx, recordBusinessAudit }) => {
      const [existing] = await tx.select().from(users).where(eq(users.id, resourceId));
      if (!existing) await recordBusinessAudit(event, resourceId);
    });
    const events = await rows();
    assert.equal(events.length, 1);
    assert.deepEqual(
      events.map((r) => [r.actorId, r.requestId, r.event]),
      [[userId, valid.requestId, event]],
    );
    assert.equal(await service.validateSession(token), userId);
    const other = await authenticate();
    await owner
      .update(sessions)
      .set({ userId: resourceId })
      .where(eq(sessions.sessionTokenHash, tokenDigest(other.token)));
    assert.equal((await run(other.req, never)).status, 401);
    await assert.rejects(async () => db.delete(auditLogSystem));
    await assert.rejects(async () => db.update(auditLogSystem).set({ requestId: "changed" }));
    for (const [name, id] of [
      [event, "invalid"],
      ["business.demo.other", resourceId],
      ["logout", resourceId],
    ]) {
      await assert.rejects(async () =>
        db.insert(auditLogSystem).values({
          id: randomUUID(),
          event: name,
          actorId: userId,
          requestId,
          resourceId: id,
          createdAt: new Date(),
        }),
      );
    }
    assert.deepEqual(await rows(), events);
  }
}

const postgres = existsSync("ops/provision.sql");
const plain = !schema.roles;
let db, owner, writer, checkLock, close;
const options = { migrationsFolder: "drizzle" };
if (postgres) {
  const { Pool } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const connectionString = process.env.BRIXA_TEST_BUSINESS_POSTGRES_URL;
  assert(connectionString && process.env.BRIXA_TEST_RBAC_APP_PASSWORD);
  const runtime = new URL(connectionString);
  runtime.username = "app_exec";
  runtime.password = process.env.BRIXA_TEST_RBAC_APP_PASSWORD;
  const config = { statement_timeout: 5000 };
  const a = new Pool({ ...config, connectionString }),
    b = new Pool({ ...config, connectionString: runtime.href });
  assert.deepEqual(
    (await a.query("SELECT current_user AS name,to_regclass('public.users') AS existing")).rows,
    [{ name: "table_owner", existing: null }],
  );
  owner = drizzle(a, { schema });
  db = writer = drizzle(b, { schema });
  await migrate(owner, options);
  checkLock = async () => {
    for (let i = 0; i < 100; i++) {
      if (
        (
          await a.query(
            "SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND usename='app_exec' AND cardinality(pg_blocking_pids(pid))>0",
          )
        ).rowCount
      )
        return;
      await pause(10);
    }
    throw Error("sin bloqueo");
  };
  close = () => Promise.all([a.end(), b.end()]);
} else {
  const { openSqlite } = await import("./src/db/sqlite-files.js");
  const { authDatabase, sqliteActivationDatabase } = await import("./src/db/activation-write.js");
  const { migrateFixture } = await import("./tests/sqlite-fixture.js");
  const url = "file:" + process.cwd() + "/" + randomUUID() + ".db";
  const a = openSqlite({ url });
  await migrateFixture(a, options);
  db = owner = authDatabase(a);
  writer = sqliteActivationDatabase({ url });
  checkLock = async () => {
    await setImmediate();
    assert.throws(() => a.exec("BEGIN IMMEDIATE"), { code: "SQLITE_BUSY" });
  };
  close = () => {
    assert.deepEqual(a.pragma("foreign_key_check"), []);
    assert.throws(
      () =>
        a.exec("INSERT OR REPLACE INTO audit_log_system SELECT * FROM audit_log_system LIMIT 1"),
      /append-only/,
    );
    a.close();
  };
}
try {
  const permission = plain ? null : "roles.read";
  if (!plain) await (await import("./src/rbac/authority.js")).synchronizeCatalog(owner);
  await checkBusinessOperations(
    owner,
    db,
    writer,
    permission,
    async (userId) => {
      const { roles, userRoles, rolePermissions } = schema;
      const roleId = randomUUID();
      await owner.insert(roles).values({ id: roleId, name: roleId, isPrincipal: false });
      await owner.insert(userRoles).values({ roleId, userId, isPrincipal: false });
      const { lockAffected } = await import("./src/db/rbac-lock.js");
      const change = async (grant) =>
        db.transaction(async (tx) => {
          await lockAffected(tx, [userId]);
          if (grant) await tx.insert(rolePermissions).values({ roleId, permissionId: permission });
          else await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
        });
      await change(true);
      return change;
    },
    checkLock,
  );
} finally {
  await close();
}
