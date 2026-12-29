import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { authRoutes, initializeAuthHttp } from "../src/auth/http-runtime.js";
import { randomUUID } from "node:crypto";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { createAdminDenialBudget } from "../src/auth/admin-denial-budget.js";
import { bootstrapInitialAdministrator } from "../src/auth/bootstrap.js";
import { createPasswordChangeService } from "../src/auth/change-password.js";
import { updateLocalAccount } from "../src/auth/recover-admin.js";
import { createSessionService } from "../src/auth/sessions.js";
import type { ActivationDatabase } from "../src/db/activation-write.js";
import type { AuthDatabase } from "../src/db/session-write.js";
import { users, sessions, initialAdministrator, auditLogSystem } from "../src/db/schema.js";
import {
  roles,
  rolePermissions,
  userRoles,
  adminScopes,
  scopePermissions,
} from "../src/db/rbac-schema.js";
import { createRoleService } from "../src/rbac/administration.js";
import { synchronizeCatalog } from "../src/rbac/authority.js";
import { holdWrite, interleave } from "./change-password-contract.js";
import { testLogin, testLoginEnv } from "./login-contract.js";

export async function checkLocalAccounts(
  db: AuthDatabase,
  second: AuthDatabase,
  runtime: AuthDatabase,
  writer: ActivationDatabase,
  wrap: (gate: ReturnType<typeof holdWrite>["gate"]) => ActivationDatabase,
  migrate: (folder: string) => Promise<void>,
  seedAudit: () => Promise<void>,
  fail: (table: "users" | "sessions" | "audit_log_system" | null) => Promise<void>,
  whileLocked: (operation: () => Promise<boolean>, userId: string) => Promise<void>,
) {
  const folder = await mkdtemp(join(tmpdir(), "brixa-local-"));
  try {
    await cp("drizzle", folder, { recursive: true });
    const path = join(folder, "meta/_journal.json");
    const journal = JSON.parse(await readFile(path, "utf8"));
    journal.entries = journal.entries.slice(0, 15);
    await writeFile(path, JSON.stringify(journal));
    await migrate(folder);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
  // El esquema de 0014 aún no tiene resource_id. Usar solo las columnas históricas.
  await seedAudit();
  const { id, event, actorId, requestId, createdAt } = auditLogSystem;
  const historical = () =>
    db.select({ id, event, actorId, requestId, createdAt }).from(auditLogSystem);
  const history = await historical();
  assert.equal(history.length, 1);
  await migrate("drizzle");
  await migrate("drizzle");
  assert.deepEqual(await historical(), history);
  await synchronizeCatalog(db);
  const previous = "previous test credential",
    next = "replacement test credential";
  const { userId: root } = await bootstrapInitialAdministrator(db, {
    email: "root@example.test",
    password: previous,
  });
  const audit = () => db.select().from(auditLogSystem).orderBy(auditLogSystem.id);
  const account = async (id: string) => (await db.select().from(users).where(eq(users.id, id)))[0];
  const hash = (await account(root)).passwordHash;
  const now = new Date();
  const ids = [root];
  for (const name of ["delegate", "member", "empty", "disabled", "pending"]) {
    const id = randomUUID();
    ids.push(id);
    await db.insert(users).values({
      id,
      canonicalIdentifier: name + "@example.test",
      passwordHash: name === "pending" ? null : hash,
      status:
        name === "disabled" ? "disabled" : name === "pending" ? "pending_activation" : "active",
      createdAt: now,
      updatedAt: now,
    });
  }
  const [, delegate, member, empty] = ids;
  const source = randomUUID(),
    target = randomUUID();
  for (const [id, userId, permissionId] of [
    [source, delegate, "roles.assign"],
    [target, member, "roles.read"],
  ]) {
    await db.insert(roles).values({ id, name: id, isPrincipal: false });
    await db.insert(userRoles).values({ userId, roleId: id, isPrincipal: false });
    await db.insert(rolePermissions).values({ roleId: id, permissionId });
  }
  await db.insert(adminScopes).values({ adminRoleId: source, targetRoleId: target });
  await db
    .insert(scopePermissions)
    .values({ adminRoleId: source, targetRoleId: target, permissionId: "roles.read" });
  await db.insert(userRoles).values({ userId: empty, roleId: target, isPrincipal: false });
  await db.delete(userRoles).where(eq(userRoles.userId, empty));
  const relations = async () =>
    [
      await db.select().from(initialAdministrator),
      await db.select().from(userRoles).orderBy(userRoles.userId),
      await db
        .select()
        .from(rolePermissions)
        .orderBy(rolePermissions.roleId, rolePermissions.permissionId),
      await db.select().from(adminScopes),
      await db.select().from(scopePermissions),
    ] as const;
  const grants = await relations();
  const login = await testLogin(writer);
  const service = createSessionService(runtime);
  const allSessions = () => db.select().from(sessions).orderBy(sessions.sessionTokenHash);
  const snapshot = async () => [
    await db.select().from(users).orderBy(users.id),
    await allSessions(),
    await audit(),
  ];
  const before = await snapshot();
  for (const email of [
    "missing@example.test",
    "disabled@example.test",
    "pending@example.test",
    "invalid",
  ]) {
    for (const patch of [{ password: next }, { email: "unused@example.test" }])
      assert.equal(await updateLocalAccount(db, email, patch, randomUUID()), false);
  }
  for (const patch of [
    { password: "short" },
    { password: "root@example.test" },
    { email: "invalid" },
  ])
    assert.equal(await updateLocalAccount(db, "root@example.test", patch, randomUUID()), false);
  await assert.rejects(
    updateLocalAccount(db, "root@example.test", { email: " MEMBER@example.test " }, randomUUID()),
    { message: "ADMIN_RECOVERY_FAILED" },
  );
  assert.deepEqual(await snapshot(), before);

  for (const id of [root, delegate, member, empty]) {
    const original = await account(id);
    const current = original.canonicalIdentifier;
    const email = "new-" + current;
    for (const change of [{ password: next }, { email: " " + email.toUpperCase() + " " }]) {
      const password = "password" in change;
      const first = await service.createSession(id),
        other = await service.createSession(id);
      const outsider = id === root ? delegate : root;
      const unrelated = await service.createSession(outsider);
      const count = (await allSessions()).length;
      const requestId = randomUUID();
      const old = await account(id);
      assert(await updateLocalAccount(db, current, change, requestId));
      const updated = await account(id);
      assert.deepEqual(updated, {
        ...old,
        updatedAt: updated.updatedAt,
        ...(password ? { passwordHash: updated.passwordHash } : { canonicalIdentifier: email }),
      });
      assert.equal((await allSessions()).length, count);
      assert.equal(await service.validateSession(first), null);
      assert.equal(await service.validateSession(other), null);
      assert.equal(await service.validateSession(unrelated), outsider);
      const events = (await audit()).filter((row) => row.requestId === requestId);
      assert.equal(events.length, 1);
      const event = events[0];
      assert.equal(event.actorId, null);
      assert.equal(event.targetUserId, id);
      assert.equal(
        event.event,
        password
          ? id === root
            ? "initial_admin_password_recovered"
            : "user_password_recovered"
          : "user_email_changed",
      );
      for (const secret of [current, email, next, previous, first, other, updated.passwordHash])
        assert(secret && !JSON.stringify(event).includes(secret));
      assert.equal(await login(current, password ? previous : next, randomUUID()), null);
      assert(await login(password ? current : email, next, randomUUID()));
    }
    const unchanged = await snapshot();
    assert(
      await updateLocalAccount(db, email, { email: " " + email.toUpperCase() + " " }, randomUUID()),
    );
    assert.deepEqual(await snapshot(), unchanged);
  }
  assert.deepEqual(await relations(), grants);

  const email = "new-empty@example.test";
  for (const patch of [{ password: previous }, { email: "unused@example.test" }]) {
    for (const table of ["users", "sessions", "audit_log_system", null] as const) {
      if (table) await fail(table);
      else await db.delete(rolePermissions).where(eq(rolePermissions.permissionId, "roles.create"));
      const saved = await snapshot();
      try {
        await assert.rejects(updateLocalAccount(db, email, patch, randomUUID()), {
          message: "ADMIN_RECOVERY_FAILED",
        });
        assert.deepEqual(await snapshot(), saved);
      } finally {
        if (table) await fail(null);
        else
          await db
            .insert(rolePermissions)
            .values(grants[2].filter((row) => row.permissionId === "roles.create"));
      }
    }
  }

  const recover = (connection: AuthDatabase, password: string) =>
    updateLocalAccount(connection, email, { password }, randomUUID());
  const first = holdWrite();
  assert(
    await interleave(first, recover(first.gate(db), previous), async () => {
      assert(await recover(second, next));
    }),
  );
  assert.equal(await login(email, next, randomUUID()), null);
  const session = await login(email, previous, randomUUID());
  assert(session);
  const changeGate = holdWrite(1);
  const change = createPasswordChangeService(wrap(changeGate.gate), testLoginEnv);
  assert.equal(
    await interleave(
      changeGate,
      change(session, previous, "another test credential", randomUUID()),
      async () => {
        assert(await recover(second, next));
      },
    ),
    false,
  );
  for (const patch of [{ password: previous }, { email: "moved@example.test" }]) {
    const gate = holdWrite(4);
    const delayedLogin = await testLogin(wrap(gate.gate));
    assert.equal(
      await interleave(
        gate,
        delayedLogin(email, "password" in patch ? next : previous, randomUUID()),
        async () => {
          assert(await updateLocalAccount(second, email, patch, randomUUID()));
        },
      ),
      null,
    );
  }
  const moved = "moved@example.test";
  const stale = holdWrite();
  assert.equal(
    await interleave(
      stale,
      updateLocalAccount(stale.gate(db), moved, { password: next }, randomUUID()),
      async () => {
        assert(await updateLocalAccount(second, moved, { email }, randomUUID()));
        assert(
          await updateLocalAccount(
            second,
            "new-member@example.test",
            { email: moved },
            randomUUID(),
          ),
        );
      },
    ),
    false,
  );
  assert(await login(email, previous, randomUUID()));
  assert(await login(moved, next, randomUUID()));
  const rootToken = await service.createSession(root);
  const admin = createRoleService(writer, createAdminDenialBudget({}));
  const actor = { userId: root, requestId: randomUUID() };
  const pending = holdWrite();
  assert.equal(
    await interleave(pending, recover(pending.gate(db), next), async () => {
      assert(await admin.disableUser(actor, rootToken, empty));
    }),
    false,
  );
  assert(await admin.reactivateUser({ ...actor, requestId: randomUUID() }, rootToken, empty));
  await whileLocked(
    () => updateLocalAccount(second, email, { email: "blocked@example.test" }, randomUUID()),
    empty,
  );
  assert.equal((await account(empty)).canonicalIdentifier, email);
  const destination = "winner@example.test";
  const results = await Promise.allSettled([
    updateLocalAccount(db, moved, { email: destination }, randomUUID()),
    updateLocalAccount(second, "new-delegate@example.test", { email: destination }, randomUUID()),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled" && r.value).length, 1);
  assert.equal(
    results.filter((r) => r.status === "rejected" && r.reason.message === "ADMIN_RECOVERY_FAILED")
      .length,
    1,
  );
  assert.equal(
    (await db.select().from(users).where(eq(users.canonicalIdentifier, destination))).length,
    1,
  );
  assert.deepEqual(await relations(), grants);

  await initializeAuthHttp("bearer", "proof", runtime, writer, {
    ...testLoginEnv,
    AUTH_PUBLIC_ORIGIN: "https://app.example.test",
    ACTIVATION_PAGE_URL: "https://app.example.test/activate",
    AUTH_TRUSTED_PROXIES: "127.0.0.1",
  });
  const server = authRoutes.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const endpoint = "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/session";
    const current = (await account(member)).canonicalIdentifier;
    for (const patch of [{ password: previous }, { email: "final@example.test" }]) {
      const token = await service.createSession(member);
      assert(token);
      const status = async () => {
        const response = await fetch(endpoint, {
          headers: { Authorization: "Bearer " + token, "X-Forwarded-Proto": "https" },
        });
        await response.text();
        return response.status;
      };
      assert.equal(await status(), 200);
      assert(await updateLocalAccount(db, current, patch, randomUUID()));
      assert.equal(await status(), 401);
    }
  } finally {
    server.close();
  }
}
