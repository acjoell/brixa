import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { recordSystemAudit, withSystemAudit } from "../auth/system-audit.js";
import { revokeUserSessions } from "../auth/sessions.js";
import type { AuthDatabase } from "../db/session-write.js";
import { lockAdministration, lockAffected } from "../db/rbac-lock.js";
import {
  adminScopes,
  permissions,
  rolePermissions,
  roles,
  scopePermissions,
  userRoles,
} from "../db/rbac-schema.js";
import { applicationCatalog } from "./catalog.js";
import type { PermissionModule } from "./permission-catalog.js";
import { inspectState, checkCatalog } from "./state.js";

type Writer = Pick<AuthDatabase, "insert" | "delete" | "update" | "select">;

type Change = Omit<Parameters<typeof recordSystemAudit>[1], "actorId" | "requestId">;

async function materialize(tx: Writer, roleId: string, permissionId: string, changes: Change[]) {
  await tx.insert(rolePermissions).values({ roleId, permissionId });
  changes.push({
    event: "principal_permission_added",
    roleId,
    permissionId,
  });
}

export async function beginBootstrap(tx: Writer) {
  await lockAdministration(tx);
  return checkCatalog(tx);
}

export async function createPrincipal(tx: Writer, userId: string, requestId: string) {
  const roleId = randomUUID();
  const changes: Change[] = [];
  await tx.insert(roles).values({ id: roleId, name: "Principal", isPrincipal: true });
  changes.push({
    event: "principal_role_created",
    roleId,
    targetUserId: userId,
  });
  for (const { id } of applicationCatalog()) await materialize(tx, roleId, id, changes);
  await tx.insert(userRoles).values({ roleId, userId, isPrincipal: true });
  await checkCatalog(tx);
  for (const change of changes)
    await recordSystemAudit(tx, { ...change, actorId: null, requestId });
}

async function removeLinks(
  tx: Writer,
  permissionId: string,
  changes: Change[],
  affected: Set<string>,
) {
  const links = await tx
    .select()
    .from(rolePermissions)
    .where(eq(rolePermissions.permissionId, permissionId))
    .orderBy(rolePermissions.roleId);
  const scopes = await tx
    .select()
    .from(scopePermissions)
    .where(eq(scopePermissions.permissionId, permissionId))
    .orderBy(scopePermissions.adminRoleId, scopePermissions.targetRoleId);
  const sources = new Set([...links.map((l) => l.roleId), ...scopes.map((s) => s.adminRoleId)]);
  // La retirada también puede completar la cobertura de ámbitos que no incluían el permiso.
  const managers = await tx
    .select({ id: adminScopes.adminRoleId })
    .from(adminScopes)
    .innerJoin(rolePermissions, eq(rolePermissions.roleId, adminScopes.targetRoleId))
    .where(eq(rolePermissions.permissionId, permissionId));
  for (const { id } of managers) sources.add(id);
  for (const roleId of sources) {
    const holders = await tx.select().from(userRoles).where(eq(userRoles.roleId, roleId));
    for (const { userId } of holders) affected.add(userId);
  }
  await tx.delete(scopePermissions).where(eq(scopePermissions.permissionId, permissionId));
  await tx.delete(rolePermissions).where(eq(rolePermissions.permissionId, permissionId));
  for (const { roleId } of links)
    changes.push({
      event: "role_permission_removed",
      roleId,
      permissionId,
    });
  for (const { adminRoleId, targetRoleId } of scopes)
    changes.push({
      event: "scope_permission_removed",
      roleId: adminRoleId,
      targetRoleId,
      permissionId,
    });
}

export async function synchronizeCatalog(
  database: Pick<AuthDatabase, "transaction">,
  ...modules: PermissionModule[]
) {
  const catalog = applicationCatalog(...modules);
  const requestId = randomUUID();
  const context = { actorId: null, requestId };
  await withSystemAudit(database, context, async (tx) => {
    await lockAdministration(tx);
    const { stored, principal } = await inspectState(tx);
    const pending = new Map(stored.map((p) => [p.id, p]));
    const affected = new Set<string>();
    const changes: Change[] = [];
    for (const { id, description, principalOnly } of catalog) {
      const old = pending.get(id);
      pending.delete(id);
      if (old && old.principalOnly !== principalOnly)
        throw new Error("La reserva de gobierno es inmutable.");
      if (old?.active && old.description === description) continue;
      if (old)
        await tx
          .update(permissions)
          .set({ description, active: true })
          .where(eq(permissions.id, id));
      else await tx.insert(permissions).values({ id, description, principalOnly, active: true });
      changes.push({
        permissionId: id,
        event: !old
          ? "permission_added"
          : old.active
            ? "permission_description_changed"
            : "permission_reactivated",
        previousValue: old?.description,
        newValue: description,
      });
      if (principal && !old?.active) {
        await materialize(tx, principal.roleId, id, changes);
        affected.add(principal.userId);
      }
    }
    for (const { id, active } of pending.values()) {
      if (!active) continue;
      await removeLinks(tx, id, changes, affected);
      await tx.update(permissions).set({ active: false }).where(eq(permissions.id, id));
      changes.push({ permissionId: id, event: "permission_retired" });
    }
    await checkCatalog(tx, catalog);
    const ids = [...affected].sort();
    await lockAffected(
      tx,
      ids.filter((id) => id !== principal?.userId),
    );
    const timestamp = new Date();
    for (const id of ids) await revokeUserSessions(tx, id, timestamp);
    for (const change of changes) await recordSystemAudit(tx, { ...context, ...change });
  });
}
