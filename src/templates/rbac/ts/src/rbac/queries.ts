import { and, eq } from "drizzle-orm";
import type { createAdminDenialBudget } from "../auth/admin-denial-budget.js";
import { confirmAdminDenial } from "../auth/managed-activation.js";
import type { ActorContext } from "../auth/managed-activation.js";
import type { ActivationDatabase } from "../db/activation-write.js";
import type { AuthDatabase } from "../db/session-write.js";
import { users } from "../db/schema.js";
import {
  adminScopes,
  scopePermissions,
  permissions,
  roles,
  rolePermissions,
  userRoles,
} from "../db/rbac-schema.js";
import { AdministrationError } from "./administration.js";
import { hasPermission } from "./effective-permissions.js";

export function createRoleQueries(
  db: AuthDatabase,
  writer: ActivationDatabase,
  denials: ReturnType<typeof createAdminDenialBudget>,
) {
  async function authorize(actor: ActorContext, permission: string) {
    if (await hasPermission(db, actor, permission)) return;
    const reservation = denials.reserve(actor.userId);
    try {
      await confirmAdminDenial(writer, reservation, {
        actorId: actor.userId,
        requestId: actor.requestId,
      });
      throw new AdministrationError("FORBIDDEN");
    } finally {
      reservation.release();
    }
  }

  return {
    async listPermissions(actor: ActorContext) {
      await authorize(actor, "permissions.read");
      return db
        .select()
        .from(permissions)
        .where(eq(permissions.active, true))
        .orderBy(permissions.id);
    },
    async listRoles(actor: ActorContext) {
      await authorize(actor, "roles.read");
      return db.select().from(roles).orderBy(roles.name);
    },
    async getRole(actor: ActorContext, id: string) {
      await authorize(actor, "roles.read");
      const rows = await db
        .select({ role: roles, permissionId: rolePermissions.permissionId })
        .from(roles)
        .leftJoin(rolePermissions, eq(roles.id, rolePermissions.roleId))
        .where(eq(roles.id, id))
        .orderBy(rolePermissions.permissionId);
      if (!rows.length) throw new AdministrationError("NOT_FOUND");
      return {
        ...rows[0].role,
        permissions: rows.flatMap((row) => (row.permissionId ? [row.permissionId] : [])),
      };
    },
    async delegation(actor: ActorContext, id: string) {
      await authorize(actor, "roles.manage-delegation");
      const rows = await db
        .select({
          source: roles.id,
          targetRoleId: adminScopes.targetRoleId,
          permissionId: scopePermissions.permissionId,
        })
        .from(roles)
        .leftJoin(adminScopes, eq(roles.id, adminScopes.adminRoleId))
        .leftJoin(
          scopePermissions,
          and(
            eq(adminScopes.adminRoleId, scopePermissions.adminRoleId),
            eq(adminScopes.targetRoleId, scopePermissions.targetRoleId),
          ),
        )
        .where(eq(roles.id, id))
        .orderBy(adminScopes.targetRoleId, scopePermissions.permissionId);
      if (!rows.length) throw new AdministrationError("NOT_FOUND");
      const scopes = new Map<string, string[]>();
      for (const { targetRoleId, permissionId } of rows) {
        if (!targetRoleId) continue;
        const ids = scopes.get(targetRoleId) ?? [];
        if (permissionId) ids.push(permissionId);
        scopes.set(targetRoleId, ids);
      }
      return Array.from(scopes, ([targetRoleId, permissions]) => ({ targetRoleId, permissions }));
    },
    async userRoles(actor: ActorContext, id: string) {
      await authorize(actor, "roles.read");
      const rows = await db
        .select({ userId: users.id, role: roles })
        .from(users)
        .leftJoin(userRoles, eq(users.id, userRoles.userId))
        .leftJoin(roles, eq(roles.id, userRoles.roleId))
        .where(eq(users.id, id))
        .orderBy(roles.name);
      if (!rows.length) throw new AdministrationError("NOT_FOUND");
      return rows.flatMap((row) => (row.role ? [row.role] : []));
    },
  };
}
