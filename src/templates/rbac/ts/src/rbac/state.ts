import { eq, or } from "drizzle-orm";
import type { AuthDatabase } from "../db/session-write.js";
import { users, initialAdministrator } from "../db/schema.js";
import {
  roles,
  permissions,
  rolePermissions,
  userRoles,
  scopePermissions,
  adminScopes,
} from "../db/rbac-schema.js";
import { applicationCatalog } from "./catalog.js";

type Reader = Pick<AuthDatabase, "select">;

function requireValid(condition: unknown): asserts condition {
  if (!condition) throw new Error("Estado institucional o catálogo RBAC incompatible.");
}

// Antes de sincronizar se valida contra el catálogo anterior, no contra el código nuevo.
export async function inspectState(db: Reader) {
  const stored = await db.select().from(permissions).orderBy(permissions.id);
  const active = new Map(stored.filter((p) => p.active).map((p) => [p.id, p]));
  const [identity] = await db.select().from(initialAdministrator);
  const [role] = await db.select().from(roles).where(eq(roles.isPrincipal, true));
  const [holder] = await db.select().from(userRoles).where(eq(userRoles.isPrincipal, true));
  if (!identity) {
    requireValid(!role && !holder && !(await db.select().from(roles).limit(1)).length);
    return { stored, principal: null };
  }
  const [user] = await db
    .select({ status: users.status })
    .from(users)
    .where(eq(users.id, identity.userId));
  requireValid(
    user?.status === "active" &&
      role &&
      holder?.roleId === role.id &&
      holder.userId === identity.userId,
  );
  requireValid(
    !(
      await db
        .select()
        .from(adminScopes)
        .where(or(eq(adminScopes.adminRoleId, role.id), eq(adminScopes.targetRoleId, role.id)))
        .limit(1)
    ).length,
  );
  const assigned = await db.select().from(rolePermissions);
  let count = 0;
  for (const link of assigned) {
    const permission = active.get(link.permissionId);
    requireValid(permission && (!permission.principalOnly || link.roleId === role.id));
    if (link.roleId === role.id) count++;
  }
  requireValid(count === active.size && count > 0);
  for (const link of await db.select().from(scopePermissions)) {
    requireValid(active.get(link.permissionId)?.principalOnly === false);
  }
  return { stored, principal: { roleId: role.id, userId: identity.userId } };
}

export async function checkCatalog(db: Reader, expected = applicationCatalog()) {
  const { stored, principal } = await inspectState(db);
  const active = new Map(stored.filter((p) => p.active).map((p) => [p.id, p]));
  requireValid(expected.length > 0 && active.size === expected.length);
  for (const p of expected) {
    const row = active.get(p.id);
    requireValid(row && row.description === p.description && row.principalOnly === p.principalOnly);
  }
  return principal;
}
