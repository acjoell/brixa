import { hashPassword } from "../src/auth/password-crypto.js";
import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { expect } from "vitest";
import type { AuthDatabase } from "../src/db/session-write.js";
import { initialAdministrator, users, sessions, auditLogSystem } from "../src/db/schema.js";
import {
  roles,
  userRoles,
  permissions,
  rolePermissions,
  adminScopes,
  scopePermissions,
} from "../src/db/rbac-schema.js";
import { bootstrapInitialAdministrator, hasInitialAdministrator } from "../src/auth/bootstrap.js";
import { insertSession } from "../src/auth/sessions.js";
import { synchronizeCatalog } from "../src/rbac/authority.js";
import { checkCatalog } from "../src/rbac/state.js";
import { effectivePermissions, hasPermission } from "../src/rbac/effective-permissions.js";
import { applicationCatalog } from "../src/rbac/catalog.js";

const credentials = { email: "principal@example.test", password: randomUUID() };
function business(description = "Aprobar", principalOnly = false) {
  return [{ resource: "orders", actions: [{ action: "approve", description, principalOnly }] }];
}

export async function checkBootstrap(
  first: AuthDatabase,
  second: AuthDatabase,
  fail: (stage: "audit" | "role" | "none") => Promise<void>,
) {
  const bootstrap = (db: AuthDatabase) => bootstrapInitialAdministrator(db, credentials);
  await expect(bootstrap(first)).rejects.toThrow("BOOTSTRAP_FAILED");
  await synchronizeCatalog(first);
  expect(await checkCatalog(first)).toBeNull();
  await first.update(permissions).set({ active: false }).where(eq(permissions.id, "roles.create"));
  await expect(bootstrap(first)).rejects.toThrow("BOOTSTRAP_FAILED");
  expect(await first.select().from(users)).toEqual([]);
  await first.update(permissions).set({ active: true }).where(eq(permissions.id, "roles.create"));
  const events = await first.select().from(auditLogSystem);
  expect(events).toHaveLength(applicationCatalog().length);
  await synchronizeCatalog(second);
  expect(await first.select().from(auditLogSystem)).toHaveLength(events.length);
  const now = new Date();
  await first.insert(users).values({
    id: randomUUID(),
    canonicalIdentifier: "taken@example.test",
    createdAt: now,
    updatedAt: now,
  });
  await expect(
    bootstrapInitialAdministrator(first, { ...credentials, email: "taken@example.test" }),
  ).rejects.toThrow("EMAIL_IN_USE");
  for (const stage of ["role", "audit"] as const) {
    await fail(stage);
    await expect(bootstrap(first)).rejects.toThrow("BOOTSTRAP_FAILED");
    expect(await second.select().from(users)).toHaveLength(1);
    expect(await second.select().from(initialAdministrator)).toHaveLength(0);
    expect(await second.select().from(roles)).toHaveLength(0);
    expect(await second.select().from(auditLogSystem)).toHaveLength(events.length);
    await fail("none");
  }
  const outcomes = await Promise.allSettled([bootstrap(first), bootstrap(second)]);
  expect(outcomes.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  expect(outcomes.find((result) => result.status === "rejected")?.reason.message).toBe(
    "ALREADY_INITIALIZED",
  );
  await expect(bootstrap(first)).rejects.toThrow("ALREADY_INITIALIZED");
  const principal = await checkCatalog(second);
  expect(principal).not.toBeNull();
  expect(await second.select().from(sessions)).toHaveLength(0);
  expect(await second.select().from(userRoles)).toEqual([{ ...principal, isPrincipal: true }]);
  const audit = await second.select().from(auditLogSystem);
  expect(audit).toHaveLength(2 * applicationCatalog().length + 2);
  expect(audit.filter((row) => row.event === "bootstrap")).toHaveLength(1);
  expect(audit.filter((row) => row.event === "principal_permission_added")).toHaveLength(
    applicationCatalog().length,
  );
  expect(audit.filter((row) => row.event === "principal_role_created")).toMatchObject([
    { roleId: principal?.roleId, targetUserId: principal?.userId },
  ]);
  expect(audit.every((row) => row.actorId === null)).toBe(true);
  expect(JSON.stringify(audit)).not.toContain(credentials.password);
}

function actor(userId: string) {
  return { userId, requestId: randomUUID() };
}

export async function checkUnavailable(db: AuthDatabase) {
  const caller = actor(randomUUID());
  await expect(effectivePermissions(db, caller)).rejects.toThrow();
  await expect(hasPermission(db, caller, "roles.read")).rejects.toThrow();
}

async function checkEffectivePermissions(
  db: AuthDatabase,
  principal: { roleId: string; userId: string },
  member: string,
  admin: string,
  other: string,
  scope: { adminRoleId: string; targetRoleId: string },
) {
  const { adminRoleId, targetRoleId: roleId } = scope;
  const list = (id: string) => effectivePermissions(db, actor(id));
  const can = (id: string, permission: string) => hasPermission(db, actor(id), permission);
  const root = principal.userId;
  const sessionsBefore = await db.select().from(sessions).orderBy(sessions.sessionTokenHash);
  const auditBefore = await db.select().from(auditLogSystem).orderBy(auditLogSystem.id);
  expect((await list(root)).sort()).toEqual(applicationCatalog().map((p) => p.id));
  expect(await can(root, "roles.create")).toBe(true);
  for (const id of [randomUUID(), "invalid", other, member]) {
    expect(await list(id)).toEqual([]);
    expect(await can(id, "roles.read")).toBe(false);
  }
  await db.update(roles).set({ name: "SUPER_ADMIN" }).where(eq(roles.id, roleId));
  const forged = {
    ...actor(member),
    isPrincipal: true,
    permissions: ["roles.create"],
    roles: ["Principal"],
  };
  expect(await hasPermission(db, forged, "roles.create")).toBe(false);

  await db.insert(rolePermissions).values([
    { roleId, permissionId: "roles.read" },
    { roleId: adminRoleId, permissionId: "roles.read" },
    { roleId: adminRoleId, permissionId: "roles.assign" },
  ]);
  await db.insert(scopePermissions).values({ ...scope, permissionId: "users.register" });
  expect(await list(member)).toEqual(["roles.read"]);
  expect(await can(member, "roles.read")).toBe(true);
  expect(await can(member, "roles.assign")).toBe(false);
  for (const id of [
    "",
    "roles",
    "roles.*",
    "*",
    "roles.Read",
    "roles.read ",
    "roles.read.extra",
    "unknown.read",
  ])
    expect(await can(root, id)).toBe(false);

  const shared = { roleId: adminRoleId, userId: member, isPrincipal: false };
  await db.insert(userRoles).values(shared);
  for (const id of [member, admin]) {
    expect(await list(id)).toEqual(["roles.assign", "roles.read"]);
    expect(await can(id, "users.register")).toBe(false);
    expect(await can(id, "users.recover")).toBe(false);
  }
  await db
    .delete(userRoles)
    .where(and(eq(userRoles.roleId, adminRoleId), eq(userRoles.userId, member)));
  expect(await list(member)).toEqual(["roles.read"]);
  expect(await can(admin, "roles.assign")).toBe(true);

  for (const status of ["disabled", "pending_activation", "active"] as const) {
    await db.update(users).set({ status }).where(eq(users.id, member));
    expect(await can(member, "roles.read")).toBe(status === "active");
    expect(await list(member)).toEqual(status === "active" ? ["roles.read"] : []);
  }
  // Una relación residual no concede un permiso inactivo, tampoco al principal.
  await db.update(permissions).set({ active: false }).where(eq(permissions.id, "roles.read"));
  expect(await can(root, "roles.read")).toBe(false);
  expect(await list(member)).toEqual([]);
  await db.update(permissions).set({ active: true }).where(eq(permissions.id, "roles.read"));
  await db.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
  expect(await can(member, "roles.read")).toBe(false);
  await db.delete(rolePermissions).where(eq(rolePermissions.roleId, adminRoleId));
  await db.delete(scopePermissions).where(eq(scopePermissions.adminRoleId, adminRoleId));

  const reserved = { roleId: principal.roleId, permissionId: "roles.create" };
  await db.delete(rolePermissions).where(eq(rolePermissions.permissionId, reserved.permissionId));
  expect(await can(root, reserved.permissionId)).toBe(false);
  await db.insert(rolePermissions).values(reserved);
  await db.update(userRoles).set({ userId: other }).where(eq(userRoles.roleId, principal.roleId));
  expect(await list(other)).toEqual([]);
  expect(await list(root)).toEqual([]);
  await db.update(userRoles).set({ userId: root }).where(eq(userRoles.roleId, principal.roleId));
  expect(await can(root, reserved.permissionId)).toBe(true);
  expect(await db.select().from(sessions).orderBy(sessions.sessionTokenHash)).toEqual(
    sessionsBefore,
  );
  expect(await db.select().from(auditLogSystem).orderBy(auditLogSystem.id)).toEqual(auditBefore);
}

export async function checkChanges(
  db: AuthDatabase,
  failAudit: (enabled: boolean) => Promise<void>,
) {
  const principal = await checkCatalog(db);
  if (!principal) throw new Error("Falta principal");
  const now = new Date();
  const [member, admin, other] = [randomUUID(), randomUUID(), randomUUID()];
  const [roleId, adminRoleId] = [randomUUID(), randomUUID()];
  for (const id of [member, admin, other])
    await db.insert(users).values({
      id,
      canonicalIdentifier: id,
      passwordHash: await hashPassword(randomUUID()),
      status: "active",
      createdAt: now,
      updatedAt: now,
    });
  for (const id of [roleId, adminRoleId])
    await db.insert(roles).values({ id, name: id, isPrincipal: false });
  // Simular el catálogo anterior a la actualización con roles ordinarios ya presentes.
  for (const id of ["users.disable", "users.reactivate", "users.read"]) {
    await db.delete(rolePermissions).where(eq(rolePermissions.permissionId, id));
    await db.update(permissions).set({ active: false }).where(eq(permissions.id, id));
  }
  await synchronizeCatalog(db);
  for (const id of ["users.disable", "users.reactivate", "users.read"]) {
    expect(applicationCatalog().find((p) => p.id === id)?.principalOnly).toBe(false);
    expect(
      await db.select().from(rolePermissions).where(eq(rolePermissions.permissionId, id)),
    ).toEqual([{ roleId: principal.roleId, permissionId: id }]);
  }
  const grant = { userId: member, roleId, isPrincipal: false };
  await db.insert(userRoles).values([grant, { ...grant, userId: admin, roleId: adminRoleId }]);
  const rejected = async (operation: PromiseLike<unknown>) =>
    expect(Promise.resolve(operation)).rejects.toThrow();
  await rejected(db.insert(roles).values({ id: randomUUID(), name: "Otro", isPrincipal: true }));
  await rejected(db.insert(userRoles).values(grant));
  await rejected(
    db.insert(userRoles).values({ ...grant, roleId: principal.roleId, isPrincipal: true }),
  );
  await rejected(db.insert(userRoles).values({ ...grant, roleId: principal.roleId }));
  await rejected(db.insert(userRoles).values({ ...grant, roleId: randomUUID() }));
  await rejected(db.insert(adminScopes).values({ adminRoleId, targetRoleId: adminRoleId }));
  const scope = { adminRoleId, targetRoleId: roleId };
  await db.insert(adminScopes).values(scope);
  const permissionId = "orders.approve";
  const sync = (description?: string, reserved?: boolean) =>
    synchronizeCatalog(db, business(description, reserved));
  const active = async () =>
    (await db.select({ id: sessions.userId }).from(sessions).where(isNull(sessions.revokedAt)))
      .map((row) => row.id)
      .sort();
  const signIn = (id: string) =>
    insertSession(db, id, { idleMs: 10000, lifetimeMs: 60000 }, Date.now());
  for (const id of [principal.userId, member, admin, other]) await signIn(id);
  await checkEffectivePermissions(db, principal, member, admin, other, scope);
  await sync();
  await expect(checkCatalog(db)).rejects.toThrow("incompatible");
  expect(await active()).toEqual([member, admin, other].sort());
  await signIn(principal.userId);
  const all = await active();
  await sync("Autorizar");
  expect(await active()).toEqual(all);
  const audit = () =>
    db
      .select()
      .from(auditLogSystem)
      .where(eq(auditLogSystem.permissionId, permissionId))
      .orderBy(auditLogSystem.id);
  expect(await audit()).toContainEqual(
    expect.objectContaining({
      event: "permission_description_changed",
      previousValue: "Aprobar",
      newValue: "Autorizar",
    }),
  );
  await expect(sync("Autorizar", true)).rejects.toThrow("inmutable");
  await expect(synchronizeCatalog(db, business(" "))).rejects.toThrow();
  const links = () =>
    db.select().from(rolePermissions).where(eq(rolePermissions.permissionId, permissionId));
  expect(await links()).toEqual([{ roleId: principal.roleId, permissionId }]);
  await db.insert(rolePermissions).values({ roleId, permissionId });
  // El permiso de una versión distinta del catálogo sigue fuera de la aplicación.
  expect(await effectivePermissions(db, actor(member))).toEqual([]);
  expect(await hasPermission(db, actor(principal.userId), permissionId)).toBe(false);
  // El miembro también administra el ámbito. El otro administrador solo delega.
  await db.insert(userRoles).values({ userId: member, roleId: adminRoleId, isPrincipal: false });
  await db.insert(scopePermissions).values({ ...scope, permissionId });
  await db.insert(scopePermissions).values({ ...scope, permissionId: "roles.delete" });
  await expect(checkCatalog(db, applicationCatalog(business("Autorizar")))).rejects.toThrow(
    "incompatible",
  );
  await db.delete(scopePermissions).where(eq(scopePermissions.permissionId, "roles.delete"));
  const before = await audit();
  await failAudit(true);
  await expect(synchronizeCatalog(db)).rejects.toThrow();
  expect(await active()).toEqual(all);
  expect(await links()).toHaveLength(2);
  expect(await audit()).toEqual(before);
  await failAudit(false);
  await synchronizeCatalog(db);
  expect(await active()).toEqual([other]);
  expect(await links()).toEqual([]);
  expect(await hasPermission(db, actor(member), permissionId)).toBe(false);
  expect(await db.select().from(scopePermissions)).toEqual([]);
  expect(await db.select().from(adminScopes)).toEqual([scope]);
  expect(await audit()).toContainEqual(
    expect.objectContaining({
      event: "scope_permission_removed",
      roleId: adminRoleId,
      targetRoleId: roleId,
    }),
  );
  await expect(sync("Autorizar", true)).rejects.toThrow("inmutable");
  expect(await db.select().from(permissions).where(eq(permissions.id, permissionId))).toMatchObject(
    [{ active: false }],
  );
  await sync();
  expect(await audit()).toContainEqual(
    expect.objectContaining({ event: "permission_reactivated" }),
  );
  expect(await links()).toEqual([{ roleId: principal.roleId, permissionId }]);
  expect(await db.select().from(scopePermissions)).toEqual([]);
  // Al retirar el único permiso del destino, el ámbito vacío pasa a cubrirlo por completo.
  await db.insert(rolePermissions).values([
    { roleId: adminRoleId, permissionId: "roles.assign" },
    { roleId, permissionId },
  ]);
  await signIn(admin);
  await failAudit(true);
  await expect(synchronizeCatalog(db)).rejects.toThrow();
  await failAudit(false);
  expect(await active()).toEqual([admin, other].sort());
  expect(await links()).toHaveLength(2);
  await synchronizeCatalog(db);
  expect(await active()).toEqual([other]);
  expect(await db.select().from(adminScopes)).toEqual([scope]);
  await db.delete(rolePermissions).where(eq(rolePermissions.roleId, adminRoleId));
  await db.insert(rolePermissions).values({ roleId, permissionId: "roles.create" });
  expect(await hasPermission(db, actor(member), "roles.create")).toBe(false);
  expect(await effectivePermissions(db, actor(member))).toEqual([]);
  await expect(checkCatalog(db)).rejects.toThrow("incompatible");
  await db.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
  await db.delete(userRoles).where(eq(userRoles.roleId, principal.roleId));
  await expect(hasInitialAdministrator(db)).rejects.toThrow("incompatible");
  await expect(synchronizeCatalog(db)).rejects.toThrow("incompatible");
}
