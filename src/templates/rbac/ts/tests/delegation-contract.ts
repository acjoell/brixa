import { hashPassword } from "../src/auth/password-crypto.js";
import { randomUUID } from "node:crypto";
import { eq, and } from "drizzle-orm";
import { expect } from "vitest";
import { createAdminDenialBudget } from "../src/auth/admin-denial-budget.js";
import { createSessionService, insertSession, revokeUserSessions } from "../src/auth/sessions.js";
import { withSessionWrite } from "../src/db/session-write.js";
import { lockInstitution } from "../src/db/rbac-lock.js";
import type { ActivationDatabase } from "../src/db/activation-write.js";
import type { AuthDatabase } from "../src/db/session-write.js";
import { users, sessions, auditLogSystem } from "../src/db/schema.js";
import {
  rolePermissions,
  userRoles,
  adminScopes,
  scopePermissions,
} from "../src/db/rbac-schema.js";
import { createRoleService } from "../src/rbac/administration.js";
import { hasPermission } from "../src/rbac/effective-permissions.js";
import { synchronizeCatalog } from "../src/rbac/authority.js";
import { checkCatalog } from "../src/rbac/state.js";

export async function checkDelegation(
  owner: AuthDatabase,
  first: ActivationDatabase,
  second: ActivationDatabase,
  waitForLock: () => Promise<void>,
  fail: (stage: "insert" | "revoke" | "audit" | "none") => Promise<void>,
) {
  const root = await checkCatalog(owner);
  if (!root) throw new Error("Falta principal");
  const { createSession, validateSession } = createSessionService(owner);
  const budget = createAdminDenialBudget({ AUTH_ADMIN_DENIAL_LIMIT: "64" });
  const principal = createRoleService(second, budget);
  const service = createRoleService(first, budget);
  const auth = [
    { userId: root.userId, requestId: randomUUID() },
    await createSession(root.userId),
  ] as const;
  const [delegate, member, other] = [randomUUID(), randomUUID(), randomUUID()];
  const now = new Date();
  for (const id of [delegate, member, other])
    await owner.insert(users).values({
      id,
      canonicalIdentifier: id,
      passwordHash: await hashPassword(randomUUID()),
      status: "active",
      createdAt: now,
      updatedAt: now,
    });
  const actor = { userId: delegate, requestId: randomUUID() };
  const login = async () => [actor, await createSession(delegate)] as const;
  const role = async (name: string) => (await principal.createRole(...auth, name)).id;
  const a = await role("Origen A"),
    b = await role("Origen B"),
    target = await role("Destino"),
    outside = await role("Externo");
  const read = "roles.read",
    view = "permissions.read";
  const deny = async (op: Promise<unknown>) => expect(op).rejects.toThrow("FORBIDDEN");
  const events = () =>
    owner
      .select()
      .from(auditLogSystem)
      .where(eq(auditLogSystem.actorId, delegate))
      .orderBy(auditLogSystem.id);
  const snapshot = async () => ({
    events: await events(),
    permissions: await owner
      .select()
      .from(rolePermissions)
      .orderBy(rolePermissions.roleId, rolePermissions.permissionId),
    sessions: await owner.select().from(sessions).orderBy(sessions.sessionTokenHash),
    assignments: await owner.select().from(userRoles).orderBy(userRoles.userId, userRoles.roleId),
  });
  const unrelated = await createSession(other);
  for (const source of [a, b]) await principal.assignRole(...auth, delegate, source);
  await principal.createScope(...auth, b, target);
  let current = await login();
  const assign = () => service.assignRole(...current, member, target);
  const revoke = () => service.revokeRole(...current, member, target);
  await deny(assign());
  await principal.grantPermission(...auth, a, "roles.assign");
  current = await login();
  await deny(assign()); // Operación en A, ámbito en B, destino vacío.
  await principal.createScope(...auth, a, target);
  current = await login();
  expect(await assign()).toBe(true);
  await deny(revoke());
  for (const id of ["roles.revoke", "roles.grant-permission", "roles.revoke-permission"])
    await principal.grantPermission(...auth, a, id);
  current = await login();
  await owner.update(users).set({ status: "disabled" }).where(eq(users.id, member));
  expect(await revoke()).toBe(true);
  await expect(assign()).rejects.toThrow("USER_INACTIVE");
  await owner.update(users).set({ status: "active" }).where(eq(users.id, member));
  await principal.grantScopePermission(...auth, a, target, read);
  await principal.grantScopePermission(...auth, b, target, view);
  await principal.grantPermission(...auth, b, "roles.assign");
  // B cubre read solo sobre otro destino. No puede completar su ámbito sobre target.
  await principal.createScope(...auth, b, outside);
  await principal.grantScopePermission(...auth, b, outside, read);
  await principal.grantPermission(...auth, target, view);
  current = await login();
  expect(await hasPermission(owner, actor, read)).toBe(false);
  await deny(service.grantPermission(...current, target, view));
  expect(await service.grantPermission(...current, target, read)).toBe(true);
  expect(await validateSession(current[1])).toBeNull();
  await principal.deleteScope(...auth, b, outside);
  current = await login();
  await deny(assign()); // Ambos orígenes permiten asignar, ninguno cubre el conjunto.
  await principal.assignRole(...auth, member, target);
  await deny(revoke());
  await principal.revokeRole(...auth, member, target);
  await principal.grantScopePermission(...auth, a, target, view);
  current = await login();
  const memberToken = await createSession(member);
  expect(await assign()).toBe(true);
  expect(await validateSession(memberToken)).toBeNull();
  // A y B cubren view. Solo A cubre read. El titular siempre pierde la sesión.
  const holder = await createSession(member);
  await principal.renameRole(...auth, target, "Destino actualizado");
  expect(await validateSession(holder)).toBe(member);
  expect(await validateSession(current[1])).toBe(delegate);
  expect(await principal.grantPermission(...auth, target, view)).toBe(false);
  expect(await validateSession(holder)).toBe(member);
  expect(await validateSession(current[1])).toBe(delegate);
  expect(await principal.revokePermission(...auth, target, view)).toBe(true);
  expect(await validateSession(holder)).toBeNull();
  expect(await validateSession(current[1])).toBe(delegate);
  const nextHolder = await createSession(member);
  for (const stage of ["revoke", "audit"] as const) {
    const prior = await snapshot();
    await fail(stage);
    await expect(service.grantPermission(...current, target, view)).rejects.toThrow(
      "ADMINISTRATION_FAILED",
    );
    await fail("none");
    expect(await snapshot()).toEqual(prior);
  }
  expect(await service.grantPermission(...current, target, view)).toBe(true);
  expect(await validateSession(nextHolder)).toBeNull();
  expect(await validateSession(current[1])).toBe(delegate);
  expect(await validateSession(unrelated)).toBe(other);
  const before = await snapshot();
  expect(await assign()).toBe(false);
  expect(await service.grantPermission(...current, target, read)).toBe(false);
  expect(await snapshot()).toEqual(before);
  await deny(service.assignRole(...current, delegate, target));
  await deny(service.revokeRole(...current, delegate, target));
  await deny(service.assignRole(...current, root.userId, target));
  await deny(service.assignRole(...current, member, root.roleId));
  await deny(service.revokeRole(...current, root.userId, root.roleId));
  await deny(service.assignRole(...current, randomUUID(), randomUUID()));
  await deny(service.assignRole(...current, member, outside));
  await deny(service.createRole(...current, "Prohibido"));
  await deny(service.renameRole(...current, target, "Prohibido"));
  await deny(service.deleteRole(...current, outside));
  await deny(service.createScope(...current, a, outside));
  await deny(service.deleteScope(...current, a, target));
  await deny(service.grantScopePermission(...current, a, target, read));
  await deny(service.revokeScopePermission(...current, a, target, read));
  for (const id of [
    "roles.create",
    "roles.rename",
    "roles.delete",
    "roles.manage-delegation",
    "roles.manage-admin",
    "users.register",
    "activation.regenerate",
    "activation.revoke",
    "users.disable",
    "users.reactivate",
    "roles.assign",
    "roles.revoke",
    "roles.grant-permission",
    "roles.revoke-permission",
    "unknown.read",
    "old.read",
  ]) {
    await deny(service.grantPermission(...current, target, id));
    await deny(service.revokePermission(...current, target, id));
  }
  await principal.assignRole(...auth, delegate, target);
  current = await login();
  await deny(service.revokeRole(...current, delegate, target));
  await deny(service.revokePermission(...current, target, read));
  await deny(service.grantPermission(...current, target, read));
  // Incluso con ambos ámbitos cubiertos prevalece ser titular del destino.
  expect(await principal.revokePermission(...auth, target, view)).toBe(true);
  expect(await validateSession(current[1])).toBeNull();
  await principal.grantPermission(...auth, target, view);
  await principal.revokeRole(...auth, delegate, target);
  current = await login();
  expect(await service.revokePermission(...current, target, read)).toBe(true);
  expect(await validateSession(current[1])).toBeNull();
  current = await login();
  expect(await service.revokePermission(...current, target, read)).toBe(false);
  expect(await validateSession(current[1])).toBe(delegate);
  await principal.grantPermission(...auth, target, "activation.revoke");
  expect(await validateSession(current[1])).toBeNull();
  current = await login();
  await deny(service.grantPermission(...current, target, read));
  // Un destino protegido queda fuera de la excepción incluso para view.
  await principal.revokePermission(...auth, target, view);
  expect(await validateSession(current[1])).toBeNull();
  await principal.grantPermission(...auth, target, view);
  current = await login();
  await principal.revokePermission(...auth, target, "activation.revoke");
  expect(await validateSession(current[1])).toBeNull();
  current = await login();
  expect(await assign()).toBe(false);
  await principal.createScope(...auth, target, outside);
  expect(await validateSession(current[1])).toBeNull();
  current = await login();
  await deny(revoke());
  await deny(service.grantPermission(...current, target, read));
  await principal.createScope(...auth, target, b);
  await principal.deleteScope(...auth, target, b);
  expect(await validateSession(current[1])).toBe(delegate);
  await principal.deleteScope(...auth, target, outside);
  expect(await validateSession(current[1])).toBeNull();
  current = await login();
  expect(await revoke()).toBe(true);
  await principal.deleteScope(...auth, b, target);
  current = await login();
  await createSession(member);
  for (const stage of ["insert", "revoke", "audit"] as const) {
    const state = await snapshot();
    await fail(stage);
    await expect(assign()).rejects.toThrow("ADMINISTRATION_FAILED");
    await fail("none");
    expect(await snapshot()).toEqual(state);
  }
  const invariant = { roleId: root.roleId, permissionId: "roles.rename" };
  await owner
    .delete(rolePermissions)
    .where(
      and(
        eq(rolePermissions.roleId, root.roleId),
        eq(rolePermissions.permissionId, invariant.permissionId),
      ),
    );
  const state = await snapshot();
  await expect(assign()).rejects.toThrow("ADMINISTRATION_FAILED");
  expect(await snapshot()).toEqual(state);
  await owner.insert(rolePermissions).values(invariant);

  // Aislar la relectura de cada relación sin que una revocación de sesión oculte el resultado.
  const link = { adminRoleId: a, targetRoleId: target, permissionId: view };
  const protection = { adminRoleId: target, targetRoleId: outside };
  const operation = { roleId: a, permissionId: "roles.assign" };
  for (const change of ["operation", "coverage", "permission", "protection", "session"]) {
    const prior = (await events()).length;
    const { pending } = await owner.transaction(async (tx) => {
      await lockInstitution(tx);
      const pending = expect(
        change === "permission" ? service.revokePermission(...current, target, view) : assign(),
      ).rejects.toThrow(change === "session" ? "INVALID_SESSION" : "FORBIDDEN");
      await waitForLock();
      if (change === "operation")
        await tx
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, a),
              eq(rolePermissions.permissionId, operation.permissionId),
            ),
          );
      if (change === "coverage" || change === "permission")
        await tx
          .delete(scopePermissions)
          .where(
            and(
              eq(scopePermissions.adminRoleId, a),
              eq(scopePermissions.targetRoleId, target),
              eq(scopePermissions.permissionId, view),
            ),
          );
      if (change === "protection") await tx.insert(adminScopes).values(protection);
      if (change === "session") await revokeUserSessions(tx, delegate, new Date());
      return { pending };
    });
    await pending;
    expect(await events()).toHaveLength(prior + (change === "session" ? 0 : 1));
    expect(await owner.select().from(userRoles).where(eq(userRoles.roleId, target))).toEqual([]);
    if (change === "operation") await owner.insert(rolePermissions).values(operation);
    if (change === "coverage" || change === "permission") {
      expect(
        await owner.select().from(rolePermissions).where(eq(rolePermissions.roleId, target)),
      ).toEqual([{ roleId: target, permissionId: view }]);
      await owner.insert(scopePermissions).values(link);
    }
    if (change === "protection")
      await owner.delete(adminScopes).where(eq(adminScopes.adminRoleId, target));
  }
  current = await login();
  const { pending, issued } = await withSessionWrite(owner, member, null, async (tx) => {
    const issued = await insertSession(
      tx,
      member,
      { idleMs: 60000, lifetimeMs: 600000 },
      Date.now(),
    );
    const pending = assign();
    await waitForLock();
    return { pending, issued };
  });
  expect(await pending).toBe(true);
  expect(await validateSession(issued)).toBeNull();
  expect(
    (await Promise.all([revoke(), principal.revokeRole(...auth, member, target)])).sort(),
  ).toEqual([false, true]);
  await Promise.all([assign(), synchronizeCatalog(owner)]);
  expect(await revoke()).toBe(true);
  await principal.deleteScope(...auth, a, target);
  current = await login();
  await deny(assign());
  await principal.createScope(...auth, target, outside);
  await principal.deleteScope(...auth, target, outside);
  await deny(assign());
  expect(await owner.select().from(adminScopes)).toEqual([]);
  expect(await validateSession(unrelated)).toBe(other);
  const history = await events();
  for (const event of [
    "role_assigned",
    "role_revoked",
    "role_permission_added",
    "role_permission_removed",
    "platform_admin_access_denied",
  ])
    expect(history).toContainEqual(expect.objectContaining({ event, requestId: actor.requestId }));
  const shared = createAdminDenialBudget({ AUTH_ADMIN_DENIAL_LIMIT: "1" });
  await deny(createRoleService(first, shared).assignRole(...current, member, target));
  await expect(
    createRoleService(second, shared).assignRole(...current, member, target),
  ).rejects.toThrow("ADMIN_DENIAL_RATE_LIMITED");
  for (const id of [delegate, member, other, root.userId])
    await revokeUserSessions(owner, id, new Date());
}
