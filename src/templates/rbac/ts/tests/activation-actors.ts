import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { AuthDatabase } from "../src/db/session-write.js";
import { initialAdministrator } from "../src/db/schema.js";
import { createSessionService } from "../src/auth/sessions.js";
import { createPrincipal, synchronizeCatalog } from "../src/rbac/authority.js";
import { rolePermissions, roles, userRoles } from "../src/db/rbac-schema.js";

export async function activationActors(owner: AuthDatabase, admin: string, outsider: string) {
  await synchronizeCatalog(owner);
  await owner.transaction(async (tx) => {
    await tx.insert(initialAdministrator).values({ singleton: "initial", userId: admin });
    await createPrincipal(tx, admin, randomUUID());
  });
  const sessions = createSessionService(owner);
  const tokens = new Map([
    [admin, await sessions.createSession(admin)],
    [outsider, await sessions.createSession(outsider)],
  ]);
  const roleId = randomUUID();
  return {
    actor: (requestId: string, userId = admin) => ({
      userId,
      requestId,
      sessionToken: tokens.get(userId),
    }),
    invalidActor: "INVALID_SESSION",
    invalidEvents: [],
    async promote(enabled: boolean) {
      if (enabled) {
        await owner.insert(roles).values({ id: roleId, name: roleId, isPrincipal: false });
        await owner.insert(rolePermissions).values({ roleId, permissionId: "users.register" });
        await owner.insert(userRoles).values({ roleId, userId: outsider, isPrincipal: false });
      } else {
        await owner.delete(userRoles).where(eq(userRoles.roleId, roleId));
        await owner.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
        await owner.delete(roles).where(eq(roles.id, roleId));
      }
    },
  };
}
