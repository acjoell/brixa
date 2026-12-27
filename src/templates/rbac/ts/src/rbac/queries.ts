import { and, eq, gt, inArray, sql } from "drizzle-orm";
import type { createAdminDenialBudget } from "../auth/admin-denial-budget.js";
import { confirmAdminDenial } from "../auth/managed-activation.js";
import type { ActorContext } from "../auth/managed-activation.js";
import type { ActivationDatabase } from "../db/activation-write.js";
import type { AuthDatabase } from "../db/session-write.js";
import { users, activationTokens, initialAdministrator } from "../db/schema.js";
import {
  adminScopes,
  scopePermissions,
  permissions,
  roles,
  rolePermissions,
  userRoles,
} from "../db/rbac-schema.js";
import { canIntervene } from "./admin-actor.js";
import { AdministrationError, canManageRole, covers, roleActions } from "./administration.js";
import { effectivePermissions } from "./effective-permissions.js";

export function createRoleQueries(
  db: AuthDatabase,
  writer: ActivationDatabase,
  denials: ReturnType<typeof createAdminDenialBudget>,
) {
  async function authorize(actor: ActorContext, ...required: string[]) {
    const grants = await effectivePermissions(db, actor);
    if (required.every((id) => grants.includes(id))) return grants;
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

  const basic = { id: users.id, email: users.canonicalIdentifier, status: users.status };
  return {
    myPermissions(actor: ActorContext) {
      return effectivePermissions(db, actor);
    },
    async listUsers(
      actor: ActorContext,
      {
        include,
        q,
        status,
        roleId,
        after,
        limit,
      }: {
        include?: "roles";
        q?: string;
        status?: typeof users.$inferSelect.status;
        roleId?: string;
        after?: string;
        limit: number;
      },
    ) {
      await authorize(actor, "users.read", ...(roleId || include ? ["roles.read"] : []));
      const rows = await db
        .select(basic)
        .from(users)
        .where(
          and(
            status && eq(users.status, status),
            after ? gt(users.id, after) : undefined,
            roleId
              ? inArray(
                  users.id,
                  db
                    .select({ id: userRoles.userId })
                    .from(userRoles)
                    .where(eq(userRoles.roleId, roleId)),
                )
              : undefined,
            q
              ? sql`${users.canonicalIdentifier} LIKE ${"%" + q.replace(/[!%_]/g, "!$&") + "%"} ESCAPE '!'`
              : undefined,
          ),
        )
        .orderBy(users.id)
        .limit(limit + 1);
      const items = rows.slice(0, limit);
      const next = rows.length > limit ? items[limit - 1].id : null;
      if (!include || !items.length) return { items, next };

      // Page accounts before joining: a membership must never consume a cursor slot.
      const assignments = await db
        .select({ userId: userRoles.userId, role: roles })
        .from(userRoles)
        .innerJoin(roles, eq(roles.id, userRoles.roleId))
        .where(
          inArray(
            userRoles.userId,
            items.map((item) => item.id),
          ),
        )
        .orderBy(roles.name);
      const grouped = new Map<string, (typeof roles.$inferSelect)[]>();
      for (const { userId, role } of assignments) {
        const assigned = grouped.get(userId) ?? [];
        assigned.push(role);
        grouped.set(userId, assigned);
      }
      return { items: items.map((item) => ({ ...item, roles: grouped.get(item.id) ?? [] })), next };
    },
    async getUser(actor: ActorContext, id: string, roleId?: string) {
      const grants = await authorize(actor, "users.read", ...(roleId ? ["roles.read"] : []));
      const [user] = await db.select(basic).from(users).where(eq(users.id, id));
      if (!user) throw new AdministrationError("NOT_FOUND");
      const [principal] = await db
        .select({ id: initialAdministrator.userId })
        .from(initialAdministrator);
      const isPrincipal = principal?.id === actor.userId;
      const other = id !== actor.userId && id !== principal?.id;
      const allowed = other && (await canIntervene(db, actor.userId, principal?.id, id));
      const actions: string[] = [];
      if (
        isPrincipal &&
        other &&
        grants.includes("users.recover") &&
        (user.status === "active" || user.status === "pending_recovery")
      )
        actions.push("users.recover");
      let activation;
      if (
        allowed &&
        user.status === "pending_activation" &&
        (grants.includes("activation.regenerate") || grants.includes("activation.revoke"))
      ) {
        const [open] = await db
          .select({ expiresAt: activationTokens.expiresAt })
          .from(activationTokens)
          .where(and(eq(activationTokens.userId, id), eq(activationTokens.status, "open")));
        const valid = !!open && open.expiresAt.getTime() > Date.now();
        activation = { valid, expiresAt: open?.expiresAt ?? null };
        if (grants.includes("activation.regenerate")) actions.push("activation.regenerate");
        if (valid && grants.includes("activation.revoke")) actions.push("activation.revoke");
      }
      if (
        allowed &&
        (user.status === "active" || user.status === "pending_recovery") &&
        grants.includes("users.disable")
      )
        actions.push("users.disable");
      if (allowed && user.status === "disabled" && grants.includes("users.reactivate"))
        actions.push("users.reactivate");
      if (roleId) {
        const [role] = await db
          .select({ isPrincipal: roles.isPrincipal, assigned: userRoles.userId })
          .from(roles)
          .leftJoin(userRoles, and(eq(userRoles.roleId, roles.id), eq(userRoles.userId, id)))
          .where(eq(roles.id, roleId));
        if (!role) throw new AdministrationError("NOT_FOUND");
        const op = role.assigned ? "roles.revoke" : "roles.assign";
        if (
          other &&
          !role.isPrincipal &&
          (role.assigned || user.status === "active") &&
          grants.includes(op) &&
          (isPrincipal || (await covers(db, actor.userId, op, { roleId, targetUserId: id }))) &&
          (await canManageRole(db, roleId, isPrincipal && grants.includes("roles.manage-admin")))
        )
          actions.push(op);
      }
      return { ...user, activation, actions };
    },
    async listPermissions(actor: ActorContext) {
      await authorize(actor, "permissions.read");
      return db
        .select()
        .from(permissions)
        .where(eq(permissions.active, true))
        .orderBy(permissions.id);
    },
    async listRoles(actor: ActorContext, includePermissions = false) {
      await authorize(actor, "roles.read", ...(includePermissions ? ["permissions.read"] : []));
      if (includePermissions) {
        const rows = await db
          .select({ role: roles, id: rolePermissions.permissionId })
          .from(roles)
          .leftJoin(rolePermissions, eq(roles.id, rolePermissions.roleId))
          .orderBy(roles.name, rolePermissions.permissionId);
        const result = new Map<string, typeof roles.$inferSelect & { permissions: string[] }>();
        for (const { role, id } of rows) {
          const item = result.get(role.id) ?? { ...role, permissions: [] as string[] };
          if (id) item.permissions.push(id);
          result.set(role.id, item);
        }
        return [...result.values()];
      }
      return db.select().from(roles).orderBy(roles.name);
    },
    async getRole(actor: ActorContext, id: string, context = false) {
      const grants = await authorize(actor, "roles.read");
      const rows = await db
        .select({ role: roles, permissionId: rolePermissions.permissionId })
        .from(roles)
        .leftJoin(rolePermissions, eq(roles.id, rolePermissions.roleId))
        .where(eq(roles.id, id))
        .orderBy(rolePermissions.permissionId);
      if (!rows.length) throw new AdministrationError("NOT_FOUND");
      const role = rows[0].role;
      const assigned = rows.flatMap((row) => (row.permissionId ? [row.permissionId] : []));
      if (!context) return { ...role, permissions: assigned };
      const [principal] = await db
        .select({ id: initialAdministrator.userId })
        .from(initialAdministrator);
      const actions = role.isPrincipal
        ? { rename: false, delete: false, grant: [], revoke: [] }
        : await roleActions(db, actor.userId, grants, id, principal?.id === actor.userId, assigned);
      return { ...role, permissions: assigned, actions };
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
