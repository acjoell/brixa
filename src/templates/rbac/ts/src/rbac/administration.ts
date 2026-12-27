import { and, eq, or, inArray, notInArray, ne } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { AdminDenialRateLimitedError } from "../auth/admin-denial-budget.js";
import type { createAdminDenialBudget } from "../auth/admin-denial-budget.js";
import { confirmAdminDenial } from "../auth/managed-activation.js";
import type { ActorContext } from "../auth/managed-activation.js";
import { parseSessionConfig } from "../auth/session-config.js";
import { revokeUserSessions, tokenDigest } from "../auth/sessions.js";
import { recordSystemAudit, SystemAuditDenied } from "../auth/system-audit.js";
import { withActivationWrite } from "../db/activation-write.js";
import type { ActivationDatabase } from "../db/activation-write.js";
import type { AuthDatabase } from "../db/session-write.js";
import { lockInstitution } from "../db/rbac-lock.js";
import { users, activationTokens } from "../db/schema.js";
import {
  roles,
  permissions,
  userRoles,
  rolePermissions,
  adminScopes,
  scopePermissions,
} from "../db/rbac-schema.js";
import { assignOrdinaryRole, insertOrdinaryRole } from "../db/rbac-write.js";
import { applicationCatalog } from "./catalog.js";
import { checkCatalog } from "./state.js";
import {
  administrative,
  administrativeGrants,
  canIntervene,
  protectedRole,
} from "./admin-actor.js";

type Code =
  | "INVALID_SESSION"
  | "FORBIDDEN"
  | "INVALID_INPUT"
  | "NOT_FOUND"
  | "ROLE_IN_USE"
  | "ACCOUNT_PENDING"
  | "USER_INACTIVE"
  | "ROLE_NAME_CONFLICT"
  | "ADMINISTRATION_FAILED";
type Reader = Pick<AuthDatabase, "select">;
type Write = Pick<AuthDatabase, "select" | "insert" | "update" | "delete">;
export class AdministrationError extends Error {
  constructor(readonly code: Code) {
    super(code);
    this.name = "AdministrationError";
  }
}

type Change = Omit<Parameters<typeof recordSystemAudit>[1], "actorId" | "requestId">;
type Require = (allowed: boolean) => void;
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const validId = (id: string) => typeof id === "string" && uuid.test(id);
function validateName(name: unknown): asserts name is string {
  if (typeof name !== "string" || !name.trim() || name.includes("\0"))
    throw new AdministrationError("INVALID_INPUT");
}

async function ordinaryRole(tx: Write, id: string, require: Require) {
  if (!validId(id)) throw new AdministrationError("INVALID_INPUT");
  const [role] = await tx.select().from(roles).where(eq(roles.id, id));
  if (!role) throw new AdministrationError("NOT_FOUND");
  require(!role.isPrincipal);
  return role;
}

async function checkPermission(tx: Write, id: string, require: Require) {
  const declared = applicationCatalog().find((p) => p.id === id);
  if (!declared) throw new AdministrationError("NOT_FOUND");
  const [permission] = await tx
    .select()
    .from(permissions)
    .where(and(eq(permissions.id, id), eq(permissions.active, true)));
  if (!permission) throw new AdministrationError("NOT_FOUND");
  require(!permission.principalOnly && !declared.principalOnly);
}

async function holders(
  tx: Write,
  roleId: string,
  includeManagers = false,
  changedPermission?: string,
) {
  if (!validId(roleId)) return [];
  // Bajo el bloqueo institucional, antes de mutar. Un solo origen sin cobertura
  // basta para revocar al delegado. Los titulares del destino siempre entran.
  const operational =
    changedPermission &&
    !administrative.has(changedPermission) &&
    applicationCatalog().some((p) => p.id === changedPermission && !p.principalOnly) &&
    !(await protectedRole(tx, roleId));
  const covered = operational
    ? tx
        .select({ id: scopePermissions.adminRoleId })
        .from(scopePermissions)
        .where(
          and(
            eq(scopePermissions.targetRoleId, roleId),
            eq(scopePermissions.permissionId, changedPermission),
          ),
        )
    : undefined;
  const managers = tx
    .select({ id: adminScopes.adminRoleId })
    .from(adminScopes)
    .where(
      and(
        eq(adminScopes.targetRoleId, roleId),
        covered ? notInArray(adminScopes.adminRoleId, covered) : undefined,
      ),
    );
  const rows = await tx
    .select({ id: userRoles.userId })
    .from(userRoles)
    .where(
      or(
        eq(userRoles.roleId, roleId),
        includeManagers ? inArray(userRoles.roleId, managers) : undefined,
      ),
    );
  return rows.map((row) => row.id);
}

type DelegatedTarget = { roleId: string } & ({ targetUserId: string } | { permissionId: string });

async function coverage(tx: Reader, userId: string, operation: string, roleId: string) {
  // La unión efectiva ya acredita la operación activa. Recuperar solo los orígenes
  // asignados que la materializan y tienen ámbito explícito sobre este destino.
  return tx
    .select({ source: adminScopes.adminRoleId, id: scopePermissions.permissionId })
    .from(userRoles)
    .innerJoin(rolePermissions, eq(rolePermissions.roleId, userRoles.roleId))
    .innerJoin(adminScopes, eq(adminScopes.adminRoleId, userRoles.roleId))
    .leftJoin(
      scopePermissions,
      and(
        eq(scopePermissions.adminRoleId, adminScopes.adminRoleId),
        eq(scopePermissions.targetRoleId, adminScopes.targetRoleId),
      ),
    )
    .where(
      and(
        eq(userRoles.userId, userId),
        eq(userRoles.isPrincipal, false),
        eq(rolePermissions.permissionId, operation),
        eq(adminScopes.targetRoleId, roleId),
      ),
    );
}

export async function covers(
  tx: Reader,
  userId: string,
  operation: string,
  target: DelegatedTarget,
) {
  const { roleId } = target;
  if (!validId(roleId)) return false;
  const rows = await coverage(tx, userId, operation, roleId);
  if ("permissionId" in target) return rows.some((row) => row.id === target.permissionId);
  if (!rows.length) return false;
  // El LEFT JOIN conserva ámbitos vacíos. Nunca sumar coberturas de distintos orígenes.
  const bySource = new Map<string, Set<string>>();
  for (const { source, id } of rows) {
    const ids = bySource.get(source) ?? new Set<string>();
    if (id !== null) ids.add(id);
    bySource.set(source, ids);
  }
  const required = await tx
    .select({ id: rolePermissions.permissionId })
    .from(rolePermissions)
    .where(eq(rolePermissions.roleId, roleId));
  return [...bySource.values()].some((ids) => required.every(({ id }) => ids.has(id)));
}

async function ownsRole(tx: Reader, userId: string, roleId: string) {
  const [own] = await tx
    .select()
    .from(userRoles)
    .where(and(eq(userRoles.userId, userId), eq(userRoles.roleId, roleId)));
  return !!own;
}

async function deletionBlockers(tx: Reader, roleId: string) {
  const [holder] = await tx
    .select({ id: userRoles.roleId })
    .from(userRoles)
    .where(eq(userRoles.roleId, roleId))
    .limit(1);
  const [reference] = await tx
    .select()
    .from(adminScopes)
    .where(or(eq(adminScopes.adminRoleId, roleId), eq(adminScopes.targetRoleId, roleId)))
    .limit(1);

  return [...(holder ? ["assignments"] : []), ...(reference ? ["delegation"] : [])];
}

export async function canManageRole(db: Reader, roleId: string, manage: boolean) {
  return manage || !(await protectedRole(db, roleId));
}

export async function roleActions(
  db: Reader,
  actorId: string,
  grants: string[],
  roleId: string,
  principal: boolean,
  assigned: string[],
) {
  const manage = principal && grants.includes("roles.manage-admin");
  const allowed = await canManageRole(db, roleId, manage);
  const own = await ownsRole(db, actorId, roleId);
  const blockers =
    principal && grants.includes("roles.delete") ? await deletionBlockers(db, roleId) : undefined;
  const active = grants.includes("permissions.read")
    ? await db
        .select({ id: permissions.id })
        .from(permissions)
        .where(and(eq(permissions.active, true), eq(permissions.principalOnly, false)))
    : [];
  const ids = new Set(active.map((p) => p.id));
  const catalog = applicationCatalog().filter((p) => !p.principalOnly && ids.has(p.id));
  const current = new Set(assigned);
  async function changes(operation: string, add: boolean) {
    if (!allowed || own || !grants.includes(operation) || !catalog.length) return [];
    const covered = principal
      ? null
      : new Set((await coverage(db, actorId, operation, roleId)).map((row) => row.id));
    return catalog
      .filter(
        ({ id }) =>
          current.has(id) !== add &&
          (manage || !administrative.has(id)) &&
          (!covered || covered.has(id)),
      )
      .map((p) => p.id);
  }
  return {
    rename: allowed && principal && grants.includes("roles.rename"),
    delete: allowed && blockers?.length === 0,
    blockers,
    grant: await changes("roles.grant-permission", true),
    revoke: await changes("roles.revoke-permission", false),
    ...(manage && !own && grants.includes("roles.manage-delegation")
      ? {
          delegationTargets: (
            await db
              .select({ id: roles.id })
              .from(roles)
              .where(and(eq(roles.isPrincipal, false), ne(roles.id, roleId)))
              .orderBy(roles.id)
          ).map((row) => row.id),
          delegable: catalog.filter((p) => !administrative.has(p.id)).map((p) => p.id),
        }
      : {}),
  };
}

export function createRoleService(
  database: ActivationDatabase,
  denials: ReturnType<typeof createAdminDenialBudget>,
  env = process.env,
) {
  const config = parseSessionConfig(env);

  async function write<T>(
    actor: ActorContext,
    token: unknown,
    permission: string,
    mutate: (
      tx: Write,
      require: Require,
      canManage: boolean,
      actorId: string,
    ) => Promise<{ result: T; changes: Change[] }>,
    affected?: (tx: Write) => Promise<string[]>,
    target?: DelegatedTarget | { targetUserId: string },
  ): Promise<T> {
    const { userId, requestId } = actor;
    const hash = tokenDigest(token);
    if (!hash || !validId(userId)) throw new AdministrationError("INVALID_SESSION");
    const context = { actorId: userId, requestId };
    let reservation: ReturnType<typeof denials.reserve> | undefined;
    try {
      try {
        return await withActivationWrite(database, async (tx) => {
          const principalId = await lockInstitution(tx);
          // Las relaciones quedan estables bajo el bloqueo institucional.
          const ids =
            affected && (target || userId === principalId)
              ? [...new Set(await affected(tx))].sort()
              : [];
          const grants = await administrativeGrants(
            tx,
            { userId, requestId },
            hash,
            config,
            principalId,
            ids,
          );
          if (!grants) throw new AdministrationError("INVALID_SESSION");
          const require: Require = (allowed) => {
            if (allowed) return;
            reservation = denials.reserve(userId);
            throw new SystemAuditDenied("platform_admin_access_denied", userId);
          };
          require(grants.includes(permission));
          if (userId !== principalId)
            require(
              !!target &&
                ("roleId" in target
                  ? await covers(tx, userId, permission, target)
                  : validId(target.targetUserId) &&
                    (await canIntervene(tx, userId, principalId, target.targetUserId))),
            );
          if (target && "targetUserId" in target)
            require(target.targetUserId !== userId && target.targetUserId !== principalId);
          const { result, changes } = await mutate(
            tx,
            require,
            userId === principalId && grants.includes("roles.manage-admin"),
            userId,
          );
          if (!(await checkCatalog(tx))) throw new AdministrationError("ADMINISTRATION_FAILED");
          if (changes.length) {
            const now = new Date();
            for (const id of ids) await revokeUserSessions(tx, id, now);
            for (const change of changes) await recordSystemAudit(tx, { ...context, ...change });
          }
          return result;
        });
      } catch (error) {
        if (!(error instanceof SystemAuditDenied) || !reservation) throw error;
        await confirmAdminDenial(database, reservation, context);
        throw new AdministrationError("FORBIDDEN");
      }
    } catch (error) {
      if (error instanceof AdministrationError || error instanceof AdminDenialRateLimitedError)
        throw error;
      throw new AdministrationError("ADMINISTRATION_FAILED");
    } finally {
      reservation?.release();
    }
  }

  function createRole(actor: ActorContext, token: unknown, name: unknown) {
    return write(actor, token, "roles.create", async (tx) => {
      validateName(name);
      const id = randomUUID();
      if (!(await insertOrdinaryRole(tx, id, name)))
        throw new AdministrationError("ROLE_NAME_CONFLICT");
      return {
        result: { id, name },
        changes: [{ event: "role_created", roleId: id, newValue: name }],
      };
    });
  }
  function renameRole(actor: ActorContext, token: unknown, roleId: string, name: unknown) {
    return write(actor, token, "roles.rename", async (tx, require, manage) => {
      const role = await ordinaryRole(tx, roleId, require);
      require(await canManageRole(tx, roleId, manage));
      validateName(name);
      const result = { id: roleId, name };
      if (role.name === name) return { result, changes: [] };
      const [duplicate] = await tx.select().from(roles).where(eq(roles.name, name));
      if (duplicate) throw new AdministrationError("ROLE_NAME_CONFLICT");
      await tx.update(roles).set({ name }).where(eq(roles.id, roleId));
      return {
        result,
        changes: [{ event: "role_renamed", roleId, previousValue: role.name, newValue: name }],
      };
    });
  }

  function deleteRole(actor: ActorContext, token: unknown, roleId: string) {
    return write(actor, token, "roles.delete", async (tx, require, manage) => {
      const role = await ordinaryRole(tx, roleId, require);
      require(await canManageRole(tx, roleId, manage));
      if ((await deletionBlockers(tx, roleId)).length) throw new AdministrationError("ROLE_IN_USE");
      const removed = await tx
        .delete(rolePermissions)
        .where(eq(rolePermissions.roleId, roleId))
        .returning();
      await tx.delete(roles).where(eq(roles.id, roleId));
      const changes: Change[] = removed.map(({ permissionId }) => ({
        event: "role_permission_removed",
        roleId,
        permissionId,
      }));
      changes.push({ event: "role_deleted", roleId, previousValue: role.name });
      return { result: true, changes };
    });
  }

  function accountStatus(status: "active" | "disabled") {
    const disable = status === "disabled";
    return (actor: ActorContext, token: unknown, targetUserId: string) =>
      write(
        actor,
        token,
        disable ? "users.disable" : "users.reactivate",
        async (tx) => {
          if (!validId(targetUserId)) throw new AdministrationError("INVALID_INPUT");
          const target = eq(users.id, targetUserId);
          const [user] = await tx
            .select({ status: users.status, recovery: users.recoveryMethod })
            .from(users)
            .where(target);
          if (!user) throw new AdministrationError("NOT_FOUND");
          if (user.status === "pending_activation")
            throw new AdministrationError("ACCOUNT_PENDING");
          if (user.status === status || (!disable && user.status === "pending_recovery"))
            return { result: false, changes: [] };
          if (disable && user.recovery) {
            const closed = await tx
              .update(activationTokens)
              .set({ status: "revoked", closedAt: new Date() })
              .where(
                and(eq(activationTokens.userId, targetUserId), eq(activationTokens.status, "open")),
              )
              .returning({ id: activationTokens.userId });
            if (closed.length)
              await recordSystemAudit(tx, {
                actorId: actor.userId,
                requestId: actor.requestId,
                targetUserId,
                event: "recovery_invalidated",
              });
          }
          await tx
            .update(users)
            .set({
              status: !disable && user.recovery ? "pending_recovery" : status,
              updatedAt: new Date(),
            })
            .where(target);
          return {
            result: true,
            changes: [{ event: disable ? "user_disabled" : "user_reactivated", targetUserId }],
          };
        },
        async () => (validId(targetUserId) ? [targetUserId] : []),
        { targetUserId },
      );
  }

  function assignment(add: boolean) {
    return (actor: ActorContext, token: unknown, targetUserId: string, roleId: string) =>
      write(
        actor,
        token,
        add ? "roles.assign" : "roles.revoke",
        async (tx, require, manage) => {
          await ordinaryRole(tx, roleId, require);
          require(await canManageRole(tx, roleId, manage));
          if (!validId(targetUserId)) throw new AdministrationError("INVALID_INPUT");
          const [user] = await tx
            .select({ status: users.status })
            .from(users)
            .where(eq(users.id, targetUserId));
          if (!user) throw new AdministrationError("NOT_FOUND");
          if (add && user.status !== "active") throw new AdministrationError("USER_INACTIVE");
          const link = and(eq(userRoles.userId, targetUserId), eq(userRoles.roleId, roleId));
          const [existing] = await tx.select().from(userRoles).where(link);
          if (!!existing === add) return { result: false, changes: [] };
          if (add) await assignOrdinaryRole(tx, targetUserId, roleId);
          else await tx.delete(userRoles).where(link);
          return {
            result: true,
            changes: [{ event: add ? "role_assigned" : "role_revoked", roleId, targetUserId }],
          };
        },
        async () => (validId(targetUserId) ? [targetUserId] : []),
        { roleId, targetUserId },
      );
  }

  function permissionChange(add: boolean) {
    return (actor: ActorContext, token: unknown, roleId: string, permissionId: string) =>
      write(
        actor,
        token,
        add ? "roles.grant-permission" : "roles.revoke-permission",
        async (tx, require, manage, actorId) => {
          await ordinaryRole(tx, roleId, require);
          require(!(await ownsRole(tx, actorId, roleId)));
          await checkPermission(tx, permissionId, require);
          require(
            (manage || !administrative.has(permissionId)) &&
              (await canManageRole(tx, roleId, manage)),
          );
          const link = and(
            eq(rolePermissions.roleId, roleId),
            eq(rolePermissions.permissionId, permissionId),
          );
          const [existing] = await tx.select().from(rolePermissions).where(link);
          if (!!existing === add) return { result: false, changes: [] };
          if (add) await tx.insert(rolePermissions).values({ roleId, permissionId });
          else await tx.delete(rolePermissions).where(link);
          return {
            result: true,
            changes: [
              {
                event: add ? "role_permission_added" : "role_permission_removed",
                roleId,
                permissionId,
              },
            ],
          };
        },
        (tx) => holders(tx, roleId, true, permissionId),
        { roleId, permissionId },
      );
  }

  function scopeChange(
    actor: ActorContext,
    token: unknown,
    roleId: string,
    targetRoleId: string,
    operation: "create" | "delete" | "grant" | "revoke",
    permissionId?: string,
  ) {
    return write(
      actor,
      token,
      "roles.manage-delegation",
      async (tx, require, manage, actorId) => {
        require(manage);
        await ordinaryRole(tx, roleId, require);
        await ordinaryRole(tx, targetRoleId, require);
        require(!(await ownsRole(tx, actorId, roleId)));
        if (roleId === targetRoleId) throw new AdministrationError("INVALID_INPUT");
        const key = { adminRoleId: roleId, targetRoleId };
        const scope = and(
          eq(adminScopes.adminRoleId, roleId),
          eq(adminScopes.targetRoleId, targetRoleId),
        );
        const links = and(
          eq(scopePermissions.adminRoleId, roleId),
          eq(scopePermissions.targetRoleId, targetRoleId),
        );
        const [existing] = await tx.select().from(adminScopes).where(scope);
        const changes: Change[] = [];
        if (operation === "create") {
          if (existing) return { result: false, changes };
          await tx.insert(adminScopes).values(key);
          changes.push({ event: "scope_created", roleId, targetRoleId });
        } else if (operation === "delete") {
          if (!existing) return { result: false, changes };
          const removed = await tx.delete(scopePermissions).where(links).returning();
          for (const row of removed)
            changes.push({
              event: "scope_permission_removed",
              roleId,
              targetRoleId,
              permissionId: row.permissionId,
            });
          await tx.delete(adminScopes).where(scope);
          changes.push({ event: "scope_deleted", roleId, targetRoleId });
        } else {
          if (!existing) throw new AdministrationError("NOT_FOUND");
          if (permissionId === undefined) throw new AdministrationError("INVALID_INPUT");
          await checkPermission(tx, permissionId, require);
          require(!administrative.has(permissionId));
          const link = and(links, eq(scopePermissions.permissionId, permissionId));
          const [present] = await tx.select().from(scopePermissions).where(link);
          const add = operation === "grant";
          if (!!present === add) return { result: false, changes };
          if (add) await tx.insert(scopePermissions).values({ ...key, permissionId });
          else await tx.delete(scopePermissions).where(link);
          changes.push({
            event: add ? "scope_permission_added" : "scope_permission_removed",
            roleId,
            targetRoleId,
            permissionId,
          });
        }
        return { result: true, changes };
      },
      async (tx) => {
        // Solo el primer ámbito y la retirada del último pueden cambiar la protección.
        const transition =
          (operation === "create" || operation === "delete") &&
          validId(roleId) &&
          validId(targetRoleId) &&
          !(await protectedRole(tx, roleId, targetRoleId));
        return holders(tx, roleId, transition);
      },
    );
  }
  return {
    disableUser: accountStatus("disabled"),
    reactivateUser: accountStatus("active"),
    createRole,
    renameRole,
    deleteRole,
    assignRole: assignment(true),
    revokeRole: assignment(false),
    grantPermission: permissionChange(true),
    revokePermission: permissionChange(false),
    createScope: (actor: ActorContext, token: unknown, source: string, target: string) =>
      scopeChange(actor, token, source, target, "create"),
    deleteScope: (actor: ActorContext, token: unknown, source: string, target: string) =>
      scopeChange(actor, token, source, target, "delete"),
    grantScopePermission: (
      actor: ActorContext,
      token: unknown,
      source: string,
      target: string,
      id: string,
    ) => scopeChange(actor, token, source, target, "grant", id),
    revokeScopePermission: (
      actor: ActorContext,
      token: unknown,
      source: string,
      target: string,
      id: string,
    ) => scopeChange(actor, token, source, target, "revoke", id),
  };
}
