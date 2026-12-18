import type { AuthDatabase } from "../src/db/session-write.js";
import { initialAdministrator } from "../src/db/schema.js";

export async function activationActors(owner: AuthDatabase, admin: string, outsider: string) {
  await owner.insert(initialAdministrator).values({ singleton: "initial", userId: admin });
  return {
    actor: (requestId: string, userId = admin) => ({ userId, requestId }),
    invalidActor: "FORBIDDEN",
    invalidEvents: ["platform_admin_access_denied"],
    async promote(enabled: boolean) {
      await owner.update(initialAdministrator).set({ userId: enabled ? outsider : admin });
    },
  };
}
