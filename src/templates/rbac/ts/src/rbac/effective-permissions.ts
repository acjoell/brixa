import { and, eq, isNotNull, isNull, or } from "drizzle-orm";
import type { ActorContext } from "../auth/managed-activation.js";
import type { AuthDatabase } from "../db/session-write.js";
import { users, initialAdministrator } from "../db/schema.js";
import { permissions, rolePermissions, roles, userRoles } from "../db/rbac-schema.js";
import { applicationCatalog } from "./catalog.js";

type Reader = Pick<AuthDatabase, "select">;
// Solo declaraciones de código. Las concesiones se vuelven a leer en cada operación.
const declared = new Map(applicationCatalog().map((p) => [p.id, p.principalOnly]));

async function readGrants(db: Reader, { userId }: ActorContext, id?: string) {
  if (typeof userId !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(userId))
    return [];

  // La identidad institucional solo valida la procedencia del rol reservado.
  const rows = await db
    .select({ id: permissions.id, principalOnly: permissions.principalOnly })
    .from(users)
    .innerJoin(userRoles, eq(userRoles.userId, users.id))
    .innerJoin(
      roles,
      and(eq(roles.id, userRoles.roleId), eq(roles.isPrincipal, userRoles.isPrincipal)),
    )
    .innerJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
    .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
    .leftJoin(initialAdministrator, eq(initialAdministrator.userId, users.id))
    .where(
      and(
        eq(users.id, userId),
        eq(users.status, "active"),
        eq(permissions.active, true),
        id === undefined ? undefined : eq(permissions.id, id),
        or(
          and(eq(roles.isPrincipal, true), isNotNull(initialAdministrator.userId)),
          and(
            eq(roles.isPrincipal, false),
            isNull(initialAdministrator.userId),
            eq(permissions.principalOnly, false),
          ),
        ),
      ),
    )
    .groupBy(permissions.id, permissions.principalOnly)
    .orderBy(permissions.id);
  return rows.filter((p) => declared.get(p.id) === p.principalOnly).map((p) => p.id);
}

export function effectivePermissions(db: Reader, actor: ActorContext): Promise<string[]> {
  return readGrants(db, actor);
}

export async function hasPermission(db: Reader, actor: ActorContext, id: string): Promise<boolean> {
  if (!declared.has(id)) return false;
  return (await readGrants(db, actor, id)).includes(id);
}
