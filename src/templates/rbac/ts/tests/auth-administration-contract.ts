import { randomUUID, randomBytes } from "node:crypto";
import { URL, URLSearchParams } from "node:url";
import { and, eq } from "drizzle-orm";
import { expect } from "vitest";
import { hashPassword } from "../src/auth/password-crypto.js";
import { updateLocalAccount } from "../src/auth/recover-admin.js";
import { createPasswordChangeService } from "../src/auth/change-password.js";
import { createAdminDenialBudget } from "../src/auth/admin-denial-budget.js";
import { createManagedActivationService } from "../src/auth/managed-activation.js";
import { createSessionService, revokeUserSessions, insertSession } from "../src/auth/sessions.js";
import { withSessionWrite } from "../src/db/session-write.js";
import type { AuthDatabase } from "../src/db/session-write.js";
import type { ActivationDatabase } from "../src/db/activation-write.js";
import { effectivePermissions } from "../src/rbac/effective-permissions.js";
import {
  sessions as sessionRows,
  activationTokens,
  auditLogSystem,
  users,
} from "../src/db/schema.js";
import { lockInstitution } from "../src/db/rbac-lock.js";
import { userRoles, rolePermissions } from "../src/db/rbac-schema.js";
import { createRoleService } from "../src/rbac/administration.js";
import { synchronizeCatalog } from "../src/rbac/authority.js";
import { checkCatalog } from "../src/rbac/state.js";

export async function checkManagedHttp(
  owner: AuthDatabase,
  db: AuthDatabase,
  roles: ReturnType<typeof createRoleService>,
  principal: readonly [{ userId: string; requestId: string }, string | null],
  base: string,
  mode: "cookie" | "bearer",
  headers: (token: string | null) => Record<string, string>,
  manager: string,
  roleId: string,
  second: string,
  origin: string,
  checkAccess: (status: number, auth: Record<string, string>, id: string) => Promise<void>,
) {
  const sessions = createSessionService(db);
  await roles.assignRole(...principal, manager, roleId);
  const proof = async () => headers(await sessions.createSession(manager));
  const root = headers(principal[1]);
  const email = "new-" + mode + "@example.test";
  const events = (requestId: string) =>
    owner.select().from(auditLogSystem).where(eq(auditLogSystem.requestId, requestId));
  const post = async (
    path: string,
    data: unknown,
    auth: Record<string, string>,
    status: number,
    csrf = true,
    deniedActor = manager,
  ) => {
    const response = await fetch(base + "/auth/" + path, {
      method: "POST",
      headers: {
        "X-Forwarded-Proto": "https",
        "Content-Type": "application/json",
        ...auth,
        ...(csrf ? { Origin: origin, "X-Requested-With": "XMLHttpRequest" } : {}),
      },
      body: JSON.stringify(data),
    });
    expect(response.status, path).toBe(status);
    const requestId = response.headers.get("x-request-id")!;
    expect(requestId).toBeTruthy();
    const body =
      status === 204
        ? null
        : ((await response.json()) as { userId: string; activationUrl: string });
    if (status === 429) expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
    if (status >= 400) {
      const messages: Record<number, string> = {
        400: "Bad Request",
        401: "Unauthorized",
        403: "Forbidden",
        404: "Not Found",
        409: "Conflict",
        429: "Too Many Requests",
        500: "Internal Server Error",
      };
      expect(body).toEqual({ error: messages[status] });
      const rows = await events(requestId);
      if (status === 403 && csrf)
        expect(rows).toEqual([
          expect.objectContaining({ event: "platform_admin_access_denied", actorId: deniedActor }),
        ]);
      else expect(rows).toEqual([]);
    }
    return { body, requestId };
  };
  const registration = { email };
  await post("register", registration, {}, 401);
  await post("register", registration, headers("bad"), 401);
  const rejected = await proof();
  await post("register", registration, rejected, 403);
  await roles.grantPermission(...principal, roleId, "users.register");
  await post("register", registration, rejected, 401);
  await roles.grantPermission(...principal, roleId, "users.read");
  const registrar = await proof();
  if (mode === "cookie") await post("register", registration, registrar, 403, false);
  await post("register", { email: "bad" }, registrar, 400);
  const registrationResult = await post("register", registration, registrar, 201);
  const userId = registrationResult.body!.userId;
  const target = { userId };
  const token = (link: string) => new URLSearchParams(new URL(link).hash.slice(1)).get("token")!;
  const original = token(registrationResult.body!.activationUrl);
  expect(original).toHaveLength(43);
  const detail = async (id: string, auth: Record<string, string>) => {
    const response = await fetch(base + "/rbac/users/" + id, {
      headers: { "X-Forwarded-Proto": "https", ...auth },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await events(response.headers.get("x-request-id")!)).toEqual([]);
    return response.json();
  };
  const basic = { id: userId, email, status: "pending_activation" };
  expect(await detail(userId, registrar)).toEqual({ ...basic, actions: [] });
  expect(await detail(userId, root)).toEqual({
    ...basic,
    activation: { valid: true, expiresAt: expect.any(String) },
    actions: ["activation.regenerate", "activation.revoke"],
  });
  expect(await events(registrationResult.requestId)).toEqual(
    expect.arrayContaining(
      ["user_created", "activation_token_issued"].map((event) =>
        expect.objectContaining({ event, actorId: manager, targetUserId: userId }),
      ),
    ),
  );
  const duplicate = await post("register", { email: email.toUpperCase() }, registrar, 200);
  expect(duplicate.body).toEqual({ created: false, userId });
  expect(await events(duplicate.requestId)).toEqual([]);
  const assignments = () => owner.select().from(userRoles).where(eq(userRoles.userId, userId));
  expect(await assignments()).toEqual([]);
  const regenerate = "activation/regenerate",
    revoke = "activation/revoke";
  await post(regenerate, target, registrar, 403);
  await post(revoke, target, registrar, 403);
  await roles.grantPermission(...principal, roleId, "activation.regenerate");
  const regenerator = await proof();
  const next = await post(regenerate, target, regenerator, 200);
  const replacement = token(next.body!.activationUrl);
  expect(replacement).not.toBe(original);
  await post("activate/validate", { token: original }, {}, 400);
  await post(revoke, target, regenerator, 403);
  await roles.grantPermission(...principal, roleId, "activation.revoke");
  const both = await proof();
  const closed = await post(revoke, target, both, 204);
  expect(await detail(userId, both)).toEqual({
    ...basic,
    activation: { valid: false, expiresAt: null },
    actions: ["activation.regenerate"],
  });
  expect(await events(closed.requestId)).toEqual([
    expect.objectContaining({
      event: "activation_token_revoked",
      actorId: manager,
      targetUserId: userId,
    }),
  ]);
  expect(await events((await post(revoke, target, both, 204)).requestId)).toEqual([]);
  await post("activate/validate", { token: replacement }, {}, 400);
  await post(regenerate, { userId: randomUUID() }, both, 409);
  await post(revoke, { userId: randomUUID() }, both, 204);
  for (const path of [regenerate, revoke])
    await post(path, { userId: principal[0].userId }, both, 403);
  await post(regenerate, { userId: principal[0].userId }, root, 409);
  const renewed = await post(regenerate, target, both, 200);
  const valid = token(renewed.body!.activationUrl);
  const password = randomUUID();
  const credentials = { email, password };
  const login = async (status = mode === "cookie" ? 204 : 200): Promise<Record<string, string>> => {
    const response = await fetch(base + "/auth/login", {
      method: "POST",
      headers: {
        "X-Forwarded-Proto": "https",
        "X-Forwarded-For": "192.0.2.10",
        "Content-Type": "application/json",
        Origin: origin,
        "X-Requested-With": "XMLHttpRequest",
      },
      body: JSON.stringify(credentials),
    });
    expect(response.status).toBe(status);
    if (!response.ok) return {};
    if (mode === "cookie") return { Cookie: response.headers.get("set-cookie")!.split(";")[0] };
    return headers(((await response.json()) as { token: string }).token);
  };
  await login(401);
  await post("activate", { token: valid, password }, {}, 204);
  expect(await assignments()).toEqual([]);
  const unassigned = await login();
  await checkAccess(403, unassigned, userId);
  await post(regenerate, target, both, 409);
  const protectedId = (await roles.createRole(...principal, "Support " + mode)).id;
  await roles.assignRole(...principal, userId, second);
  await checkAccess(401, unassigned, userId);
  await roles.assignRole(...principal, userId, protectedId);
  await roles.grantPermission(...principal, protectedId, "users.register");
  await post(regenerate, target, both, 403);
  await owner.update(users).set({ status: "disabled" }).where(eq(users.id, userId));
  await post(revoke, target, both, 403);
  expect(await assignments()).toHaveLength(2);
  await roles.revokePermission(...principal, protectedId, "users.register");
  await roles.createScope(...principal, protectedId, second);
  await post(revoke, target, both, 403);
  await roles.deleteScope(...principal, protectedId, second);
  await post(revoke, target, both, 204);
  // Una cuenta pendiente con una asignación protegida preexistente no requiere sesión.
  const pending = await post("register", { email: "pending-" + mode + "@example.test" }, root, 201);
  const protectedUser = { userId: pending.body!.userId };
  await owner.insert(userRoles).values({ ...protectedUser, roleId, isPrincipal: false });
  expect(await detail(protectedUser.userId, both)).toEqual({
    id: protectedUser.userId,
    email: "pending-" + mode + "@example.test",
    status: "pending_activation",
    actions: [],
  });
  await post(regenerate, protectedUser, both, 403);
  await post(revoke, protectedUser, both, 403);
  await post(regenerate, protectedUser, root, 200);
  await post(revoke, protectedUser, root, 204);
  // Once denegaciones HTTP y una de roles agotan la misma cuota.
  const lastId = randomUUID();
  await expect(
    roles.createRole(
      { userId: manager, requestId: lastId },
      await sessions.createSession(manager),
      "denied",
    ),
  ).rejects.toThrow("FORBIDDEN");
  expect((await events(lastId)).map((row) => row.event).sort()).toEqual([
    "platform_admin_abuse_detected",
    "platform_admin_access_denied",
  ]);
  await post(revoke, protectedUser, both, 429);
  await post("register", registration, both, 200);
  const disable = "users/disable",
    reactivate = "users/reactivate";
  await post(disable, target, both, 429);
  await post(disable, target, {}, 401);
  await post(reactivate, target, headers("bad"), 401);
  await post(disable, { userId: "bad" }, root, 400);
  await post(reactivate, { ...target, status: "active" }, root, 400);
  for (const path of [disable, reactivate]) {
    await post(path, { userId: randomUUID() }, root, 404);
    await post(path, protectedUser, root, 409);
    await post(
      path,
      { userId: principal[0].userId.toUpperCase() },
      root,
      403,
      true,
      principal[0].userId,
    );
  }

  // Cuenta independiente para probar denegaciones sin agotar la cuota anterior.
  const operator = randomUUID();
  await owner.insert(users).values({
    id: operator,
    canonicalIdentifier: operator + "@example.test",
    passwordHash: await hashPassword(randomUUID()),
    status: "active",
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  const operatorRole = (await roles.createRole(...principal, "Status " + mode)).id;
  await roles.assignRole(...principal, operator, operatorRole);
  const loginOperator = async () => headers(await sessions.createSession(operator));
  const unprivileged = await loginOperator();
  await post(disable, { userId: randomUUID() }, unprivileged, 403, true, operator);
  await roles.grantPermission(...principal, operatorRole, "users.disable");
  await post(disable, target, unprivileged, 401);
  await post(reactivate, target, await loginOperator(), 403, true, operator);
  await roles.grantPermission(...principal, operatorRole, "users.reactivate");
  const op = await loginOperator();
  if (mode === "cookie") await post(disable, target, op, 403, false);
  for (const path of [disable, reactivate]) {
    await post(path, { userId: operator }, op, 403, true, operator);
    await post(path, { userId: principal[0].userId }, op, 403, true, operator);
  }
  const account = async () => (await owner.select().from(users).where(eq(users.id, userId)))[0];
  const before = await account();
  const history = () =>
    owner
      .select()
      .from(sessionRows)
      .where(eq(sessionRows.userId, userId))
      .orderBy(sessionRows.sessionTokenHash);
  const verifyChange = async (
    path: string,
    auth: Record<string, string>,
    actorId: string,
    event: string,
  ) => {
    const result = await post(path, target, auth, 204);
    expect(await events(result.requestId)).toEqual([
      expect.objectContaining({ event, actorId, targetUserId: userId }),
    ]);
    const current = await account(),
      stored = await history();
    expect(await events((await post(path, target, auth, 204)).requestId)).toEqual([]);
    expect(await account()).toEqual(current);
    expect(await history()).toEqual(stored);
  };
  await verifyChange(reactivate, op, operator, "user_reactivated");
  await roles.grantPermission(...principal, second, "roles.read");
  const reader = await login();
  await checkAccess(200, reader, userId);
  const old = [await sessions.createSession(userId), await sessions.createSession(userId)];
  const own = { userId, requestId: randomUUID() };
  expect(await effectivePermissions(db, own)).toContain("permissions.read");
  const links = await assignments();
  await verifyChange(disable, op, operator, "user_disabled");
  await checkAccess(401, reader, userId);
  expect(await assignments()).toEqual(links);
  expect(await effectivePermissions(db, own)).toEqual([]);
  expect((await history()).every((row) => row.revokedAt !== null)).toBe(true);
  expect(await sessions.createSession(userId)).toBeNull();
  await login(401);
  await expect(roles.assignRole(...principal, userId, operatorRole)).rejects.toThrow(
    "USER_INACTIVE",
  );
  await roles.revokeRole(...principal, userId, second);
  const count = (await history()).length;
  await verifyChange(reactivate, op, operator, "user_reactivated");
  expect(await history()).toHaveLength(count);
  expect(await account()).toEqual({ ...before, status: "active", updatedAt: expect.any(Date) });
  expect((await assignments()).map((row) => row.roleId)).toEqual([protectedId]);
  for (const token of old) expect(await sessions.validateSession(token)).toBeNull();
  await checkAccess(401, reader, userId);
  await checkAccess(403, await login(), userId);
  await roles.assignRole(...principal, userId, second);
  const restored = await login();
  await checkAccess(200, restored, userId);

  // La identidad local cambia, pero el acceso sigue dependiendo del mismo UUID y sus roles.
  const newEmail = "updated-" + email;
  const correlation = randomUUID();
  expect(await updateLocalAccount(owner, email, { email: newEmail }, correlation)).toBe(true);
  expect(await events(correlation)).toEqual([
    expect.objectContaining({ event: "user_email_changed", actorId: null, targetUserId: userId }),
  ]);
  await checkAccess(401, restored, userId);
  credentials.email = newEmail;
  const renamed = await login();
  const newPassword = randomUUID();
  const changed = await post("password", { currentPassword: password, newPassword }, renamed, 204);
  expect(await events(changed.requestId)).toEqual([
    expect.objectContaining({ event: "password_changed", actorId: userId }),
  ]);
  await checkAccess(401, renamed, userId);
  await login(401);
  credentials.password = newPassword;
  await checkAccess(200, await login(), userId);
  for (const id of ["users.disable", "users.reactivate"]) {
    await roles.grantPermission(...principal, protectedId, id);
    await post(disable, target, op, 403, true, operator);
    await verifyChange(disable, root, principal[0].userId, "user_disabled");
    await post(reactivate, target, op, 403, true, operator);
    await verifyChange(reactivate, root, principal[0].userId, "user_reactivated");
    await roles.revokePermission(...principal, protectedId, id);
  }
  await roles.createScope(...principal, protectedId, second);
  await post(disable, target, op, 403, true, operator);
  await roles.deleteScope(...principal, protectedId, second);
  await post(reactivate, target, op, 204);
  const audit = JSON.stringify(await owner.select().from(auditLogSystem));
  for (const secret of [
    original,
    replacement,
    valid,
    principal[1]!,
    password,
    newPassword,
    newEmail,
  ])
    expect(audit).not.toContain(secret);
}

export async function checkActivationLocks(
  owner: AuthDatabase,
  first: ActivationDatabase,
  second: ActivationDatabase,
  wait: () => Promise<void>,
  fail: (stage: "audit" | "token" | "status" | "revoke" | "close" | "none") => Promise<void>,
) {
  const root = await checkCatalog(owner);
  if (!root) throw new Error("Falta principal");
  const sessions = createSessionService(owner);
  const budget = createAdminDenialBudget({});
  const managed = createManagedActivationService(first, {}, Date.now, budget);
  const roles = createRoleService(second, budget);
  const auth = [
    { userId: root.userId, requestId: randomUUID() },
    await sessions.createSession(root.userId),
  ] as const;
  const password = randomUUID();
  const admin = randomUUID(),
    now = new Date();
  await owner.insert(users).values({
    id: admin,
    canonicalIdentifier: admin + "@example.test",
    passwordHash: await hashPassword(password),
    status: "active",
    createdAt: now,
    updatedAt: now,
  });
  const roleId = (await roles.createRole(...auth, "Gestión de altas")).id;
  const permissionId = "activation.regenerate";
  await roles.grantPermission(...auth, roleId, permissionId);
  await roles.assignRole(...auth, admin, roleId);
  const principal = { ...auth[0], sessionToken: auth[1] };
  const created = await managed.registerAccount(principal, "locked@example.test");
  if (!created.created) throw new Error("Falta alta");
  const { userId } = created;
  const tokens = () =>
    owner.select().from(activationTokens).where(eq(activationTokens.userId, userId));
  const events = (id: string) =>
    owner.select().from(auditLogSystem).where(eq(auditLogSystem.requestId, id));
  const actor = {
    userId: admin,
    requestId: randomUUID(),
    sessionToken: await sessions.createSession(admin),
  };
  const change = () => managed.regenerateActivationToken(actor, userId);
  const original = await tokens();
  for (const [permissionId, run] of [
    ["users.register", () => managed.registerAccount(principal, "no@example.test")],
    ["activation.regenerate", () => managed.regenerateActivationToken(principal, userId)],
    ["activation.revoke", () => managed.revokeActivationToken(principal, userId)],
  ] as const) {
    await owner
      .delete(rolePermissions)
      .where(
        and(
          eq(rolePermissions.roleId, root.roleId),
          eq(rolePermissions.permissionId, permissionId),
        ),
      );
    await expect(run()).rejects.toThrow("FORBIDDEN");
    await owner.insert(rolePermissions).values({ roleId: root.roleId, permissionId });
    expect(await tokens()).toEqual(original);
  }
  await expect(
    managed.revokeActivationToken({ ...principal, sessionToken: actor.sessionToken }, userId),
  ).rejects.toThrow("INVALID_SESSION");
  for (const stage of ["close", "token", "audit"] as const) {
    await fail(stage);
    try {
      await expect(change()).rejects.toThrow("MANAGED_ACTIVATION_FAILED");
    } finally {
      await fail("none");
    }
    expect(await tokens()).toEqual(original);
    expect(await events(actor.requestId)).toEqual([]);
  }
  const permission = and(
    eq(rolePermissions.roleId, roleId),
    eq(rolePermissions.permissionId, permissionId),
  );
  for (const reason of ["permission", "protection", "session"]) {
    actor.requestId = randomUUID();
    const { pending } = await owner.transaction(async (tx) => {
      await lockInstitution(tx);
      const pending = expect(change()).rejects.toThrow(
        reason === "session" ? "INVALID_SESSION" : "FORBIDDEN",
      );
      await wait();
      if (reason === "permission") await tx.delete(rolePermissions).where(permission);
      if (reason === "protection")
        await tx.insert(userRoles).values({ userId, roleId, isPrincipal: false });
      if (reason === "session") await revokeUserSessions(tx, admin, new Date());
      return { pending };
    });
    await pending;
    expect(await tokens()).toEqual(original);
    expect(await events(actor.requestId)).toHaveLength(reason === "session" ? 0 : 1);
    if (reason === "permission")
      await owner.insert(rolePermissions).values({ roleId, permissionId });
    if (reason === "protection") await owner.delete(userRoles).where(eq(userRoles.userId, userId));
  }
  actor.requestId = randomUUID();
  actor.sessionToken = await sessions.createSession(admin);
  const { pending, issued } = await withSessionWrite(owner, admin, null, async (tx) => {
    const issued = await insertSession(
      tx,
      admin,
      { idleMs: 60000, lifetimeMs: 600000 },
      Date.now(),
    );
    const pending = change();
    await wait();
    return { pending, issued };
  });
  await pending;
  expect(await sessions.validateSession(issued)).toBe(admin);
  await Promise.all([synchronizeCatalog(owner), change()]);
  const [result, removed] = await Promise.allSettled([
    change(),
    roles.revokePermission(...auth, roleId, permissionId),
  ]);
  expect(removed).toEqual({ status: "fulfilled", value: true });

  if (result.status === "rejected") expect(result.reason.message).toBe("INVALID_SESSION");
  expect(await sessions.validateSession(issued)).toBeNull();
  await expect(change()).rejects.toThrow("INVALID_SESSION");
  expect((await tokens()).filter((row) => row.status === "open")).toHaveLength(1);
  await roles.grantPermission(...auth, roleId, permissionId);
  actor.sessionToken = await sessions.createSession(admin);
  const changePassword = createPasswordChangeService(second, {
    LOGIN_ABUSE_HMAC_KEY: randomBytes(32).toString("hex"),
  });
  const [credentials, activation] = await Promise.allSettled([
    changePassword(actor.sessionToken, password, randomUUID(), randomUUID()),
    change(),
  ]);
  expect(credentials).toEqual({ status: "fulfilled", value: true });
  if (activation.status === "rejected") expect(activation.reason.message).toBe("INVALID_SESSION");
  await expect(change()).rejects.toThrow("INVALID_SESSION");
  const statusService = createRoleService(first, budget);
  const targetId = randomUUID();
  await owner.insert(users).values({
    id: targetId,
    canonicalIdentifier: targetId + "@example.test",
    passwordHash: await hashPassword(password),
    status: "active",
    createdAt: now,
    updatedAt: now,
  });
  const status = async () =>
    (await owner.select({ status: users.status }).from(users).where(eq(users.id, targetId)))[0]
      .status;
  await roles.grantPermission(...auth, roleId, "users.disable");
  actor.sessionToken = await sessions.createSession(admin);
  const disable = () => statusService.disableUser(actor, actor.sessionToken, targetId);
  const expired = await insertSession(
    owner,
    admin,
    { idleMs: 60000, lifetimeMs: 600000 },
    Date.now() - 120000,
  );
  await expect(statusService.disableUser(actor, expired, targetId)).rejects.toThrow(
    "INVALID_SESSION",
  );
  for (const [permissionId, operation] of [
    ["users.disable", statusService.disableUser],
    ["users.reactivate", statusService.reactivateUser],
  ] as const) {
    await owner
      .delete(rolePermissions)
      .where(
        and(
          eq(rolePermissions.roleId, root.roleId),
          eq(rolePermissions.permissionId, permissionId),
        ),
      );
    await expect(operation(...auth, targetId)).rejects.toThrow("FORBIDDEN");
    await owner.insert(rolePermissions).values({ roleId: root.roleId, permissionId });
  }
  const old = await sessions.createSession(targetId);
  for (const stage of ["status", "revoke", "audit"] as const) {
    actor.requestId = randomUUID();
    await fail(stage);
    try {
      await expect(disable()).rejects.toThrow("ADMINISTRATION_FAILED");
    } finally {
      await fail("none");
    }
    expect(await status()).toBe("active");
    expect(await sessions.validateSession(old)).toBe(targetId);
    expect(await events(actor.requestId)).toEqual([]);
  }
  for (const reason of ["permission", "protection", "session"]) {
    actor.requestId = randomUUID();
    const { pending } = await owner.transaction(async (tx) => {
      await lockInstitution(tx);
      const pending = expect(disable()).rejects.toThrow(
        reason === "session" ? "INVALID_SESSION" : "FORBIDDEN",
      );
      await wait();
      if (reason === "permission")
        await tx
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, roleId),
              eq(rolePermissions.permissionId, "users.disable"),
            ),
          );
      if (reason === "protection")
        await tx.insert(userRoles).values({ userId: targetId, roleId, isPrincipal: false });
      if (reason === "session") await revokeUserSessions(tx, admin, new Date());
      return { pending };
    });
    await pending;
    expect(await status()).toBe("active");
    expect(await events(actor.requestId)).toHaveLength(reason === "session" ? 0 : 1);
    if (reason === "permission")
      await owner.insert(rolePermissions).values({ roleId, permissionId: "users.disable" });
    if (reason === "protection")
      await owner.delete(userRoles).where(eq(userRoles.userId, targetId));
  }
  actor.sessionToken = await sessions.createSession(admin);
  const race = await withSessionWrite(owner, targetId, null, async (tx) => {
    const issued = await insertSession(
      tx,
      targetId,
      { idleMs: 60000, lifetimeMs: 600000 },
      Date.now(),
    );
    const pending = disable();
    await wait();
    return { issued, pending };
  });
  expect(await race.pending).toBe(true);
  expect(await sessions.validateSession(race.issued)).toBeNull();
  expect(await sessions.validateSession(old)).toBeNull();
  const [off, on] = await Promise.all([disable(), roles.reactivateUser(...auth, targetId)]);
  expect(on).toBe(true);
  expect(await status()).toBe(off ? "disabled" : "active");
  await roles.reactivateUser(...auth, targetId);
  const proof = await sessions.createSession(targetId);
  const [disabled, changed] = await Promise.all([
    disable(),
    changePassword(proof, password, randomUUID(), randomUUID()),
    synchronizeCatalog(owner),
  ]);
  expect(disabled).toBe(true);
  expect(typeof changed).toBe("boolean");
  expect(await sessions.validateSession(proof)).toBeNull();
  expect(await status()).toBe("disabled");
  await roles.reactivateUser(...auth, targetId);
  const [attempt, assignment] = await Promise.allSettled([
    disable(),
    roles.assignRole(...auth, targetId, roleId),
  ]);
  if (assignment.status === "fulfilled") {
    expect(assignment.value).toBe(true);
    expect(attempt).toMatchObject({ status: "rejected", reason: { code: "FORBIDDEN" } });
    expect(await status()).toBe("active");
  } else {
    expect(assignment.reason.code).toBe("USER_INACTIVE");
    expect(attempt).toEqual({ status: "fulfilled", value: true });
    expect(await status()).toBe("disabled");
  }
  await revokeUserSessions(owner, admin, new Date());
  await revokeUserSessions(owner, root.userId, new Date());
}
