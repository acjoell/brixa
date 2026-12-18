import type { ActivationAuthority } from "./managed-activation.js";
import { parseSessionConfig } from "./session-config.js";
import { tokenDigest } from "./sessions.js";
import { lockInstitution } from "../db/rbac-lock.js";
import { administrativeGrants, protectedRole } from "../rbac/admin-actor.js";
import { checkCatalog } from "../rbac/state.js";

// El presupuesto se consulta solo al denegar, tras revalidar la autoridad actual.
export const activationAuthority: ActivationAuthority = {
  async authorize(tx, actor, action, targetUserId, env) {
    const hash = tokenDigest(actor.sessionToken);
    if (!hash) return null;
    const principalId = await lockInstitution(tx);
    const grants = await administrativeGrants(
      tx,
      { userId: actor.userId, requestId: actor.requestId },
      hash,
      parseSessionConfig(env),
      principalId,
      targetUserId ? [targetUserId] : [],
    );
    if (!grants) return null;
    const permission =
      action === "register"
        ? "users.register"
        : action === "regenerate"
          ? "activation.regenerate"
          : "activation.revoke";
    if (!grants.includes(permission)) return false;
    if (
      targetUserId &&
      actor.userId !== principalId &&
      (targetUserId === principalId || (await protectedRole(tx, { userId: targetUserId })))
    )
      return false;
    // El alta y los códigos no alteran las relaciones de autoridad.
    return Boolean(await checkCatalog(tx));
  },
};
