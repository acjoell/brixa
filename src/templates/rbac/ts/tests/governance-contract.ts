import { hashPassword } from "../src/auth/password-crypto.js";
import { checkActivationLocks } from "./auth-administration-contract.js";
import { checkDelegation } from "./delegation-contract.js";
import { randomUUID } from "node:crypto";
import { eq, and, isNull } from "drizzle-orm";
import { expect } from "vitest";
import { createAdminDenialBudget } from "../src/auth/admin-denial-budget.js";
import { withSessionWrite } from "../src/db/session-write.js";
import { createSessionService, insertSession, revokeUserSessions } from "../src/auth/sessions.js";
import type { ActivationDatabase } from "../src/db/activation-write.js";
import type { AuthDatabase } from "../src/db/session-write.js";
import { users, sessions, auditLogSystem } from "../src/db/schema.js";
import {
  roles,
  permissions,
  rolePermissions,
  userRoles,
  adminScopes,
  scopePermissions,
} from "../src/db/rbac-schema.js";
import { createRoleService } from "../src/rbac/administration.js";
import { checkCatalog } from "../src/rbac/state.js";
import { synchronizeCatalog } from "../src/rbac/authority.js";

export async function checkGovernance(
  owner: AuthDatabase,
  first: ActivationDatabase,
  second: ActivationDatabase,
  waitForAssignment: () => Promise<void>,
  fail: (
    stage: "insert" | "revoke" | "audit" | "token" | "status" | "close" | "none",
  ) => Promise<void>,
) {
  const root = await checkCatalog(owner);
  if (!root) throw new Error("Falta principal");
  const budget = createAdminDenialBudget({ AUTH_ADMIN_DENIAL_LIMIT: "30" });
  const service = createRoleService(first, budget);
  const peer = createRoleService(second, budget);
  const actor = { userId: root.userId, requestId: randomUUID() };
  const { createSession } = createSessionService(owner);
  const token = await createSession(root.userId);
  const auth = [actor, token] as const;
  const [member, shared, manager, other] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const now = new Date();
  for (const id of [member, shared, manager, other])
    await owner.insert(users).values({
      id,
      canonicalIdentifier: id,
      passwordHash: await hashPassword(randomUUID()),
      status: "active",
      createdAt: now,
      updatedAt: now,
    });
  const active = async () =>
    (await owner.select().from(sessions).where(isNull(sessions.revokedAt)))
      .map((s) => s.userId)
      .sort();
  const events = () =>
    owner
      .select()
      .from(auditLogSystem)
      .where(eq(auditLogSystem.requestId, actor.requestId))
      .orderBy(auditLogSystem.id);
  const snapshot = async () => ({
    events: await events(),
    sessions: await active(),
    assignments: await owner.select().from(userRoles).orderBy(userRoles.userId, userRoles.roleId),
  });
  const deny = async (op: Promise<unknown>) => expect(op).rejects.toThrow("FORBIDDEN");
  const missing = async (op: Promise<unknown>) => expect(op).rejects.toThrow("NOT_FOUND");
  const race = async (a: Promise<boolean>, b: Promise<boolean>) =>
    expect((await Promise.all([a, b])).sort()).toEqual([false, true]);
  const role = (await service.createRole(...auth, "Norte")).id;
  const admin = (await service.createRole(...auth, "Soporte")).id;
  const read = "roles.read";
  const otherRead = "permissions.read";
  await expect(service.renameRole(...auth, role, " ")).rejects.toThrow("INVALID_INPUT");
  await expect(service.renameRole(...auth, role, "Soporte")).rejects.toThrow("ROLE_NAME_CONFLICT");
  await deny(service.renameRole(...auth, root.roleId, "Otro"));
  await deny(service.deleteRole(...auth, root.roleId));
  await deny(service.assignRole(...auth, member, root.roleId));
  await deny(service.revokeRole(...auth, root.userId, root.roleId));
  await deny(service.assignRole(...auth, root.userId, role));
  await deny(service.revokeRole(...auth, root.userId, role));
  await missing(service.assignRole(...auth, randomUUID(), role));
  await missing(service.assignRole(...auth, other, randomUUID()));
  for (const status of ["pending_activation", "disabled"] as const) {
    await owner.update(users).set({ status }).where(eq(users.id, member));
    await expect(service.assignRole(...auth, member, role)).rejects.toThrow("USER_INACTIVE");
  }
  await owner.update(users).set({ status: "active" }).where(eq(users.id, member));
  const outsider = await createSession(other);
  await deny(service.assignRole({ ...actor, userId: other }, outsider, member, role));
  await createSession(member);
  await createSession(member);
  for (const stage of ["insert", "revoke", "audit"] as const) {
    const before = await snapshot();
    await fail(stage);
    await expect(service.assignRole(...auth, member, role)).rejects.toThrow(
      "ADMINISTRATION_FAILED",
    );
    await fail("none");
    expect(await snapshot()).toEqual(before);
  }
  const withdraw = async (permissionId: string) =>
    owner
      .delete(rolePermissions)
      .where(
        and(
          eq(rolePermissions.roleId, root.roleId),
          eq(rolePermissions.permissionId, permissionId),
        ),
      );
  const restore = async (permissionId: string) =>
    owner.insert(rolePermissions).values({ roleId: root.roleId, permissionId });
  await withdraw("roles.rename");
  const before = await snapshot();
  await expect(service.assignRole(...auth, member, role)).rejects.toThrow("ADMINISTRATION_FAILED");
  expect(await snapshot()).toEqual(before);
  await restore("roles.rename");
  await race(service.assignRole(...auth, member, role), peer.assignRole(...auth, member, role));
  expect(await active()).toEqual([other, root.userId].sort());
  await service.assignRole(...auth, shared, role);
  await service.assignRole(...auth, manager, admin);
  await createSession(member);
  await createSession(shared);
  await createSession(manager);
  const live = await active();
  expect(await service.renameRole(...auth, role, " Sur ")).toEqual({ id: role, name: " Sur " });
  expect(await active()).toEqual(live);
  const unchanged = await snapshot();
  expect(await service.renameRole(...auth, role, " Sur ")).toEqual({ id: role, name: " Sur " });
  expect(await service.assignRole(...auth, member, role)).toBe(false);
  expect(await service.revokeRole(...auth, other, role)).toBe(false);
  expect(await snapshot()).toEqual(unchanged);
  await expect(service.deleteRole(...auth, role)).rejects.toThrow("ROLE_IN_USE");

  await deny(service.grantPermission(...auth, role, "roles.manage-admin"));
  await deny(service.revokePermission(...auth, root.roleId, read));
  await deny(service.grantPermission(...auth, root.roleId, read));
  await missing(service.grantPermission(...auth, role, "unknown.read"));
  await owner
    .insert(permissions)
    .values({ id: "old.read", active: false, principalOnly: false, description: "Anterior" });
  await missing(service.grantPermission(...auth, role, "old.read"));
  await owner.insert(userRoles).values({ roleId: role, userId: root.userId, isPrincipal: false });
  await deny(service.grantPermission(...auth, role, read));
  await deny(service.revokePermission(...auth, role, read));
  await deny(service.createScope(...auth, role, admin));
  await owner
    .delete(userRoles)
    .where(and(eq(userRoles.roleId, role), eq(userRoles.userId, root.userId)));
  await race(
    service.grantPermission(...auth, role, read),
    peer.grantPermission(...auth, role, read),
  );
  expect(await active()).toEqual([other, manager, root.userId].sort());
  await createSession(member);
  const stable = await snapshot();
  expect(await service.grantPermission(...auth, role, read)).toBe(false);
  expect(await service.revokePermission(...auth, role, otherRead)).toBe(false);
  expect(await snapshot()).toEqual(stable);
  await service.grantPermission(...auth, admin, "roles.assign");
  await service.grantPermission(...auth, admin, "users.register");
  await service.revokePermission(...auth, admin, "users.register");
  expect(await active()).toEqual([member, other, root.userId].sort());
  await withdraw("roles.manage-admin");
  await deny(service.assignRole(...auth, manager, admin));
  await deny(service.grantPermission(...auth, admin, read));
  await deny(service.grantPermission(...auth, role, "users.register"));
  await restore("roles.manage-admin");

  await expect(service.createScope(...auth, admin, admin)).rejects.toThrow("INVALID_INPUT");
  await missing(service.createScope(...auth, admin, randomUUID()));
  await missing(service.createScope(...auth, randomUUID(), role));
  await deny(service.createScope(...auth, admin, root.roleId));
  await missing(service.grantScopePermission(...auth, admin, role, read));
  await createSession(manager);
  await race(service.createScope(...auth, admin, role), peer.createScope(...auth, admin, role));
  expect(await active()).toEqual([member, other, root.userId].sort());
  await missing(service.grantScopePermission(...auth, admin, role, "old.read"));
  for (const p of [
    "roles.create",
    "roles.assign",
    "users.register",
    "activation.revoke",
    "users.disable",
    "users.reactivate",
    "activation.regenerate",
  ])
    await deny(service.grantScopePermission(...auth, admin, role, p));
  await createSession(manager);
  await race(
    service.grantScopePermission(...auth, admin, role, read),
    peer.grantScopePermission(...auth, admin, role, read),
  );
  expect(await active()).toEqual([member, other, root.userId].sort());
  const delegated = await createSession(manager);
  await deny(service.assignRole({ ...actor, userId: manager }, delegated, member, admin));
  const same = await snapshot();
  expect(await service.assignRole({ ...actor, userId: manager }, delegated, member, role)).toBe(
    false,
  );
  expect(await service.createScope(...auth, admin, role)).toBe(false);
  expect(await service.grantScopePermission(...auth, admin, role, read)).toBe(false);
  expect(await service.revokeScopePermission(...auth, admin, role, otherRead)).toBe(false);
  expect(await snapshot()).toEqual(same);
  await service.revokePermission(...auth, role, read);
  await withdraw("roles.assign");
  await deny(service.assignRole(...auth, member, role));
  await restore("roles.assign");
  expect(await active()).toEqual([manager, other, root.userId].sort());
  await createSession(manager);
  await service.revokeScopePermission(...auth, admin, role, read);
  expect(await active()).toEqual([other, root.userId].sort());
  expect(await owner.select().from(adminScopes)).toEqual([
    { adminRoleId: admin, targetRoleId: role },
  ]);
  expect(await owner.select().from(scopePermissions)).toEqual([]);
  await service.grantScopePermission(...auth, admin, role, read);

  await createSession(shared);
  await owner.update(users).set({ status: "disabled" }).where(eq(users.id, shared));
  expect(await service.revokeRole(...auth, shared, role)).toBe(true);
  expect(await active()).toEqual([other, root.userId].sort());
  await service.revokePermission(...auth, admin, "roles.assign");
  await withdraw("roles.manage-admin");
  await deny(service.revokeRole(...auth, manager, admin));
  await restore("roles.manage-admin");
  await service.grantPermission(...auth, admin, "roles.assign");
  await service.revokeRole(...auth, manager, admin);
  await service.revokeRole(...auth, member, role);
  for (const id of [admin, role])
    await expect(service.deleteRole(...auth, id)).rejects.toThrow("ROLE_IN_USE");
  await service.deleteScope(...auth, admin, role);
  expect(await service.deleteScope(...auth, admin, role)).toBe(false);
  expect(await owner.select().from(scopePermissions)).toEqual([]);
  await Promise.all([synchronizeCatalog(owner), service.grantPermission(...auth, role, read)]);
  // La emisión ya posee la fila del usuario (o la reserva de escritura SQLite).
  const { assignment } = await withSessionWrite(owner, member, null, async (tx) => {
    await insertSession(tx, member, { idleMs: 60000, lifetimeMs: 600000 }, Date.now());
    const assignment = service.assignRole(...auth, member, role);
    await waitForAssignment();
    return { assignment };
  });
  expect(await assignment).toBe(true);
  expect(await active()).toEqual([other, root.userId].sort());
  await service.revokeRole(...auth, member, role);
  expect(await active()).toEqual([other, root.userId].sort());
  await service.deleteRole(...auth, role);
  await service.deleteRole(...auth, admin);
  expect(await owner.select().from(roles).where(eq(roles.id, role))).toEqual([]);
  const history = await events();
  for (const entry of [
    { event: "role_renamed", roleId: role, previousValue: "Norte", newValue: " Sur " },
    { event: "role_deleted", roleId: role, previousValue: " Sur " },
    { event: "role_assigned", roleId: role, targetUserId: member },
    { event: "role_revoked", roleId: role, targetUserId: shared },
    { event: "role_permission_added", roleId: admin, permissionId: "roles.assign" },
    { event: "role_permission_removed", roleId: admin, permissionId: "roles.assign" },
    { event: "scope_created", roleId: admin, targetRoleId: role },
    { event: "scope_deleted", roleId: admin, targetRoleId: role },
    { event: "scope_permission_added", roleId: admin, targetRoleId: role, permissionId: read },
    { event: "scope_permission_removed", roleId: admin, targetRoleId: role, permissionId: read },
    { event: "platform_admin_access_denied", actorId: manager },
  ])
    expect(history).toContainEqual(expect.objectContaining({ actorId: actor.userId, ...entry }));
  expect(await checkCatalog(owner)).toEqual(root);
  for (const id of [other, root.userId]) await revokeUserSessions(owner, id, new Date());
  await checkDelegation(owner, first, second, waitForAssignment, fail);
  await checkActivationLocks(owner, first, second, waitForAssignment, fail);
}
