import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { systemAuditCatalog } from "../src/auth/audit-events.js";
import { createPasswordChangeService } from "../src/auth/change-password.js";
import { testLogin } from "./login-contract.js";
import { hashPassword } from "../src/auth/password-crypto.js";
import { recoverInitialAdministrator } from "../src/auth/recover-admin.js";
import { createSessionService } from "../src/auth/sessions.js";
import type { ActivationDatabase } from "../src/db/activation-write.js";
import type { AuthDatabase } from "../src/db/session-write.js";
import { auditLogSystem, initialAdministrator, sessions, users } from "../src/db/schema.js";
import { holdWrite, interleave } from "./change-password-contract.js";

type Database = AuthDatabase;
const event = "initial_admin_password_recovered";

export async function checkAdminRecovery(
  owner: Database,
  secondOwner: Database,
  runtime: Database,
  runtimeWriter: ActivationDatabase,
  wrapWriter: (gate: (database: Database) => Database) => ActivationDatabase,
  upgrade: () => Promise<void>,
  failAudit: (enabled: boolean) => Promise<unknown>,
  seed: (id: string, email: string, hash: string, principal: boolean) => void | Promise<void>,
) {
  const email = "initial@example.test";
  const previous = "original test credential";
  const next = "test recovered credential";
  const final = "final recovered credential";
  const recover = (password: unknown, requestId: string) =>
    recoverInitialAdministrator(owner, password, requestId);
  assert.equal(await recover(next, "missing"), false);
  assert.deepEqual(systemAuditCatalog[event], { category: "security", severity: "warning" });
  const userId = randomUUID();
  await seed(userId, email, await hashPassword(previous), true);
  const login = await testLogin(runtimeWriter);
  const validation = createSessionService(runtime);
  async function issue(password: string, requestId: string, identifier = email) {
    const token = await login(identifier, password, requestId);
    assert(token);
    return token;
  }
  // The fixture starts on 0005, before the current login schema exists.
  const legacySessions = createSessionService(owner);
  const first = await legacySessions.createSession(userId);
  const second = await legacySessions.createSession(userId);
  assert(first && second);
  const outsider = randomUUID();
  await seed(outsider, "other@example.test", await hashPassword(previous), false);
  const historicalFields = {
    id: users.id,
    canonicalIdentifier: users.canonicalIdentifier,
    status: users.status,
    passwordHash: users.passwordHash,
    createdAt: users.createdAt,
    updatedAt: users.updatedAt,
  };
  const unrelated = await legacySessions.createSession(outsider);
  assert(unrelated);
  const read = async () =>
    [
      await owner.select(historicalFields).from(users).orderBy(users.id),
      await owner.select().from(initialAdministrator),
      await owner.select().from(sessions).orderBy(sessions.sessionTokenHash),
      await owner
        .select({
          id: auditLogSystem.id,
          event: auditLogSystem.event,
          actorId: auditLogSystem.actorId,
          requestId: auditLogSystem.requestId,
          createdAt: auditLogSystem.createdAt,
        })
        .from(auditLogSystem)
        .orderBy(auditLogSystem.id),
    ] as const;
  const historical = await read();
  await upgrade();
  assert.deepEqual(await read(), historical);
  // @@INSERT:preparePrincipal@@
  const before = await read();
  const status = (value: "disabled" | "active") =>
    owner.update(users).set({ status: value }).where(eq(users.id, userId));
  await status("disabled");
  assert.equal(await recover(next, "disabled"), false);
  assert.equal(await recover("\ud800", "invalid"), false);
  assert.equal(
    (await owner.select().from(users).where(eq(users.id, userId)))[0].status,
    "disabled",
  );
  await status("active");
  assert.equal(await recover(email.toUpperCase(), "policy-rejected"), false);
  assert.deepEqual(await read(), before);
  await failAudit(true);
  try {
    await assert.rejects(recover(next, "rollback"), (error: unknown) => {
      assert(error instanceof Error);
      assert.equal(error.message, "ADMIN_RECOVERY_FAILED");
      assert.equal(error.cause, undefined);
      return true;
    });
  } finally {
    await failAudit(false);
  }
  assert.deepEqual(await read(), before);

  assert.equal(await recover(next, "success"), true);
  assert.equal(await validation.validateSession(first), null);
  assert.equal(await validation.validateSession(second), null);
  assert.equal(await validation.validateSession(unrelated), outsider);
  const [updated] = await owner.select().from(users).where(eq(users.id, userId));
  const original = before[0].find(({ id }) => id === userId);
  assert(original);
  assert.equal(updated.recoveryMethod, null);
  assert.deepEqual(
    { ...updated, passwordHash: original.passwordHash, updatedAt: original.updatedAt },
    { ...original, recoveryMethod: null },
  );
  assert.deepEqual(await owner.select().from(initialAdministrator), before[1]);
  assert.equal((await owner.select().from(sessions)).length, before[2].length);
  assert.equal(await login(email, previous, "obsolete"), null);
  let token = await issue(next, "new-password");

  const staleLogin = holdWrite(4);
  const loginOnHold = await testLogin(wrapWriter(staleLogin.gate));
  assert.equal(
    await interleave(staleLogin, loginOnHold(email, next, "stale-login"), async () => {
      assert.equal(await recover(final, "beats-login"), true);
    }),
    null,
  );
  assert.equal(await validation.validateSession(token), null);
  token = await issue(final, "change-race");
  const staleChange = holdWrite(1);
  const change = createPasswordChangeService(wrapWriter(staleChange.gate), {
    LOGIN_ABUSE_HMAC_KEY: randomBytes(32).toString("hex"),
  });
  assert.equal(
    await interleave(staleChange, change(token, final, previous, "stale-change"), async () => {
      assert.equal(await recover(next, "beats-change"), true);
    }),
    false,
  );
  assert.equal(await validation.validateSession(token), null);

  const delayed = holdWrite();
  assert.equal(
    await interleave(
      delayed,
      recoverInitialAdministrator(delayed.gate(owner), final, "last-recovery"),
      async () => {
        assert.equal(
          await recoverInitialAdministrator(secondOwner, previous, "first-recovery"),
          true,
        );
      },
    ),
    true,
  );
  assert.equal(await login(email, previous, "concurrent-obsolete"), null);
  assert(await issue(final, "concurrent-winner"));
  const events = await owner.select().from(auditLogSystem).where(eq(auditLogSystem.event, event));
  assert.deepEqual(events.map(({ requestId }) => requestId).sort(), [
    "beats-change",
    "beats-login",
    "first-recovery",
    "last-recovery",
    "success",
  ]);
  assert(events.every(({ actorId }) => actorId === null));
  const logs = JSON.stringify(events);
  for (const secret of [
    first,
    second,
    unrelated,
    token,
    previous,
    next,
    final,
    original.passwordHash,
  ])
    assert(secret && !logs.includes(secret));
}
