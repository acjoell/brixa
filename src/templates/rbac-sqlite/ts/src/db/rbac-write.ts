import type { AuthDatabase } from "./session-write.js";
import { roles, userRoles } from "./rbac-schema.js";

export async function insertOrdinaryRole(
  tx: Pick<AuthDatabase, "insert">,
  id: string,
  name: string,
) {
  const [row] = await tx
    .insert(roles)
    .values({ id, name, isPrincipal: false })
    .onConflictDoNothing({ target: roles.name })
    .returning({ id: roles.id });
  return row !== undefined;
}

export async function assignOrdinaryRole(
  tx: Pick<AuthDatabase, "insert">,
  userId: string,
  roleId: string,
) {
  await tx.insert(userRoles).values({ userId, roleId, isPrincipal: false });
}
