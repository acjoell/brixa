import { and, eq, inArray, ne } from "drizzle-orm";
import type { ActorContext } from "../auth/managed-activation.js";
import type { parseSessionConfig } from "../auth/session-config.js";
import { isSessionValid, readSession } from "../auth/sessions.js";
import { lockAffected } from "../db/rbac-lock.js";
import { adminScopes, rolePermissions, userRoles } from "../db/rbac-schema.js";
import { lockSession } from "../db/session-write.js";
import type { AuthDatabase } from "../db/session-write.js";
import { effectivePermissions } from "./effective-permissions.js";

type Reader = Pick<AuthDatabase, "select">;
export const administrative: ReadonlySet<string> = new Set([
  "users.register",
  "activation.regenerate",
  "activation.revoke",
  "users.disable",
  "users.reactivate",
  "roles.assign",
  "roles.revoke",
  "roles.grant-permission",
  "roles.revoke-permission",
]);

export async function protectedRole(
  tx: Reader,
  target: string | { userId: string },
  excludingTarget?: string,
) {
  const assigned =
    typeof target === "string"
      ? target
      : tx
          .select({ id: userRoles.roleId })
          .from(userRoles)
          .where(eq(userRoles.userId, target.userId));
  const [capability] = await tx
    .select()
    .from(rolePermissions)
    .where(
      and(
        typeof assigned === "string"
          ? eq(rolePermissions.roleId, assigned)
          : inArray(rolePermissions.roleId, assigned),
        inArray(rolePermissions.permissionId, [...administrative]),
      ),
    )
    .limit(1);
  if (capability) return true;
  const [scope] = await tx
    .select()
    .from(adminScopes)
    .where(
      and(
        typeof assigned === "string"
          ? eq(adminScopes.adminRoleId, assigned)
          : inArray(adminScopes.adminRoleId, assigned),
        excludingTarget ? ne(adminScopes.targetRoleId, excludingTarget) : undefined,
      ),
    )
    .limit(1);
  return !!scope;
}

export async function canIntervene(
  db: Reader,
  actorId: string,
  principalId: string | undefined,
  targetId: string,
) {
  return (
    actorId === principalId ||
    (targetId !== principalId && !(await protectedRole(db, { userId: targetId })))
  );
}

// El llamador ya posee el bloqueo institucional.
export async function administrativeGrants(
  tx: Reader,
  actor: ActorContext,
  hash: string,
  config: ReturnType<typeof parseSessionConfig>,
  principalId: string | undefined,
  affected: string[],
) {
  const locks = new Set(affected);
  locks.add(actor.userId);
  if (principalId) locks.delete(principalId);
  await lockAffected(tx, [...locks].sort());
  await lockSession(tx, hash);
  const [session] = await readSession(tx, hash);
  if (!isSessionValid(config, session, Date.now()) || session.userId !== actor.userId) return null;
  return effectivePermissions(tx, actor);
}
