import { randomUUID } from "node:crypto";
import type { AuthDatabase } from "../db/session-write.js";
import { users, initialAdministrator } from "../db/schema.js";
import { isInitialAdministrator } from "./initial-administrator.js";
import { parseSessionConfig } from "./session-config.js";
import { insertSession } from "./sessions.js";
import { bind } from "./enrollment.js";
import { recordSystemAudit, SystemAuditDenied, withSystemAudit } from "./system-audit.js";

// Solo desde el retorno validado de una intención de alta sin invitación.
export async function signup(
  db: AuthDatabase,
  email: string,
  subject: string,
  requestId: string,
  deadline: number,
  env: NodeJS.ProcessEnv,
) {
  const config = parseSessionConfig(env);
  return withSystemAudit(db, { actorId: null, requestId }, async (tx) => {
    const [principal] = await tx.select().from(initialAdministrator);
    if (!principal || !(await isInitialAdministrator(tx, principal.userId)))
      throw new SystemAuditDenied("external_identity_denied");
    const userId = randomUUID(),
      now = new Date();
    const [row] = await tx
      .insert(users)
      .values({ id: userId, canonicalIdentifier: email, createdAt: now, updatedAt: now })
      .onConflictDoNothing()
      .returning({ id: users.id });
    if (!row) throw new SystemAuditDenied("external_identity_denied");
    const audit = { actorId: userId, requestId };
    await recordSystemAudit(tx, { ...audit, event: "user_created" });
    await bind(tx, userId, subject, requestId, deadline);
    await recordSystemAudit(tx, { ...audit, event: "account_activated" });
    const token = await insertSession(tx, userId, config, Date.now());
    await recordSystemAudit(tx, { ...audit, event: "login_succeeded" });
    return token;
  });
}
