import { hasActivationAuthority, readActivation } from "../db/activation-write.js";
import { AdminDenialRateLimitedError } from "./admin-denial-budget.js";
import { isInitialAdministrator } from "./initial-administrator.js";
import type { ActivationAuthority } from "./managed-activation.js";

export const activationAuthority: ActivationAuthority = {
  async preflight(database, actorId, denials) {
    const wait = denials.retryAfter(actorId);
    if (
      wait !== undefined &&
      !(await readActivation(database, (connection) => isInitialAdministrator(connection, actorId)))
    )
      throw new AdminDenialRateLimitedError(wait);
  },
  authorize: (tx, actor) => hasActivationAuthority(tx, actor.userId),
};
