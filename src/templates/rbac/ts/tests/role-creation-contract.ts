import { hashPassword } from "../src/auth/password-crypto.js";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { expect } from "vitest";
import { createAdminDenialBudget } from "../src/auth/admin-denial-budget.js";
import { createManagedActivationService } from "../src/auth/managed-activation.js";
import { insertSession, revokeUserSessions } from "../src/auth/sessions.js";
import type { ActivationDatabase } from "../src/db/activation-write.js";
import type { AuthDatabase } from "../src/db/session-write.js";
import { auditLogSystem, users, sessions } from "../src/db/schema.js";
import { roles, rolePermissions, userRoles } from "../src/db/rbac-schema.js";
import { createRoleService } from "../src/rbac/administration.js";
import { checkCatalog } from "../src/rbac/state.js";

export async function checkRoleCreation(
  owner: AuthDatabase,
  first: ActivationDatabase,
  second: ActivationDatabase,
  fail: (stage: "insert" | "event" | "none") => Promise<void>,
  blocked: (run: () => Promise<unknown>, change: "permission" | "session") => Promise<void>,
) {
  const principal = await checkCatalog(owner);
  if (!principal) throw new Error("Falta el principal");
  const env = { AUTH_ADMIN_DENIAL_LIMIT: "1" };
  const budget = createAdminDenialBudget(env);
  const service = createRoleService(first, budget, env);
  const peer = createRoleService(second, budget, env);
  const actor = { userId: principal.userId, requestId: randomUUID() };
  const issue = (id: string, age = 0, idleMs = 600000) =>
    insertSession(owner, id, { idleMs, lifetimeMs: 86400000 }, Date.now() - age);
  const token = await issue(actor.userId);
  const create = (name: unknown) =>
    service.createRole({ ...actor, requestId: randomUUID() }, token, name);
  const snapshot = async () => ({
    roles: await owner.select().from(roles).orderBy(roles.id),
    audit: await owner.select().from(auditLogSystem).orderBy(auditLogSystem.id),
    sessions: await owner.select().from(sessions).orderBy(sessions.sessionTokenHash),
  });
  const ordinary = { userId: randomUUID(), requestId: randomUUID() };
  const now = new Date();
  await owner.insert(users).values({
    id: ordinary.userId,
    canonicalIdentifier: ordinary.userId,
    passwordHash: await hashPassword(randomUUID()),
    status: "active",
    createdAt: now,
    updatedAt: now,
  });
  const otherToken = await issue(ordinary.userId);
  const idle = await issue(actor.userId, 120000, 60000);
  const absolute = await issue(actor.userId, 13 * 3600000, 86400000);
  const initial = await snapshot();
  for (const invalid of ["", null, "  ", "x\0y", { name: "Otro", isPrincipal: true }])
    await expect(create(invalid)).rejects.toThrow("INVALID_INPUT");
  for (const invalid of ["", idle, absolute, otherToken])
    await expect(service.createRole(actor, invalid, "Bad")).rejects.toThrow("INVALID_SESSION");
  await expect(
    service.createRole({ ...actor, userId: randomUUID() }, token, "Bad"),
  ).rejects.toThrow("INVALID_SESSION");
  await owner.update(users).set({ status: "disabled" }).where(eq(users.id, actor.userId));
  await expect(create("Bad")).rejects.toThrow("INVALID_SESSION");
  await owner.update(users).set({ status: "active" }).where(eq(users.id, actor.userId));
  for (const stage of ["insert", "event"] as const) {
    await fail(stage);
    await expect(create("Rollback")).rejects.toThrow("ADMINISTRATION_FAILED");
    await fail("none");
  }
  const materialized = { roleId: principal.roleId, permissionId: "roles.rename" };
  await owner
    .delete(rolePermissions)
    .where(
      and(
        eq(rolePermissions.roleId, principal.roleId),
        eq(rolePermissions.permissionId, materialized.permissionId),
      ),
    );
  await expect(create("Inconsistente")).rejects.toThrow("ADMINISTRATION_FAILED");
  await owner.insert(rolePermissions).values(materialized);
  expect(await snapshot()).toEqual(initial);

  await fail("event");
  await expect(service.createRole(ordinary, otherToken, "No")).rejects.toThrow(
    "ADMINISTRATION_FAILED",
  );
  await fail("none");
  expect(budget.retryAfter(ordinary.userId)).toBeUndefined();
  expect(await snapshot()).toEqual(initial);
  await expect(service.createRole(ordinary, otherToken, "No")).rejects.toThrow("FORBIDDEN");
  await expect(peer.createRole(ordinary, otherToken, "No")).rejects.toThrow(
    "ADMIN_DENIAL_RATE_LIMITED",
  );
  const activation = createManagedActivationService(first, env, Date.now, budget);
  await expect(
    activation.registerAccount({ ...ordinary, sessionToken: otherToken }, "other@example.test"),
  ).rejects.toThrow("ADMIN_DENIAL_RATE_LIMITED");
  const denied = await owner
    .select()
    .from(auditLogSystem)
    .where(eq(auditLogSystem.requestId, ordinary.requestId));
  expect(denied.map((row) => row.event).sort()).toEqual([
    "platform_admin_abuse_detected",
    "platform_admin_access_denied",
  ]);
  expect(denied.every((row) => row.actorId === ordinary.userId)).toBe(true);
  expect((await snapshot()).roles).toEqual(initial.roles);

  const name = "  Ventas Norte  ";
  const role = await service.createRole(actor, token, name);
  expect(role.name).toBe(name);
  expect(await owner.select().from(roles).where(eq(roles.id, role.id))).toEqual([
    { ...role, isPrincipal: false },
  ]);
  expect(await owner.select().from(userRoles).where(eq(userRoles.roleId, role.id))).toEqual([]);
  expect(
    await owner.select().from(rolePermissions).where(eq(rolePermissions.roleId, role.id)),
  ).toEqual([]);
  const events = await owner
    .select()
    .from(auditLogSystem)
    .where(eq(auditLogSystem.requestId, actor.requestId));
  expect(events).toMatchObject([
    { event: "role_created", actorId: actor.userId, roleId: role.id, newValue: name },
  ]);
  expect(JSON.stringify(events)).not.toContain(token);
  const beforeDuplicate = await snapshot();
  await expect(create(name)).rejects.toThrow("ROLE_NAME_CONFLICT");
  expect(await snapshot()).toEqual(beforeDuplicate);
  const concurrent = (name: string) =>
    peer.createRole({ ...actor, requestId: randomUUID() }, token, name);
  const results = await Promise.all([create("Uno"), concurrent("Dos")]);
  expect(new Set(results.map((row) => row.id)).size).toBe(2);
  const race = await Promise.allSettled([create("Tres"), concurrent("Tres")]);
  expect(race.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(race.find((r) => r.status === "rejected")?.reason.message).toBe("ROLE_NAME_CONFLICT");
  const committed = await snapshot();
  expect(committed.roles).toHaveLength(initial.roles.length + 4);
  expect(committed.audit.filter((row) => row.event === "role_created")).toHaveLength(4);
  expect(committed.sessions).toEqual(initial.sessions);
  expect(await checkCatalog(owner)).toEqual(principal);
  expect(budget.retryAfter(actor.userId)).toBeUndefined();

  await blocked(() => create("Sin permiso"), "permission");
  expect(budget.retryAfter(actor.userId)).toBeDefined();
  // Con permiso otra vez, la cuota agotada no impide una operación autorizada.
  await create("Restablecido");
  await blocked(() => create("Revocada"), "session");
  await expect(create("Revocada")).rejects.toThrow("INVALID_SESSION");
  const final = await snapshot();
  expect(final.roles).toHaveLength(initial.roles.length + 5);
  expect(final.audit.filter((row) => row.event === "role_created")).toHaveLength(5);
  expect(await checkCatalog(owner)).toEqual(principal);
  await revokeUserSessions(owner, ordinary.userId, new Date());
}
