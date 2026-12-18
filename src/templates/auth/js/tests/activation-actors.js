import { initialAdministrator } from "../src/db/schema.js";

export async function activationActors(owner, admin, outsider) {
  await owner.insert(initialAdministrator).values({ singleton: "initial", userId: admin });
  return {
    actor: (requestId, userId = admin) => ({ userId, requestId }),
    invalidActor: "FORBIDDEN",
    invalidEvents: ["platform_admin_access_denied"],
    async promote(enabled) {
      await owner.update(initialAdministrator).set({ userId: enabled ? outsider : admin });
    },
  };
}
