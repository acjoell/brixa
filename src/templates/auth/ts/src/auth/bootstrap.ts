import { randomUUID } from "node:crypto";
import type { AuthDatabase } from "../db/session-write.js";
import { initialAdministrator, users } from "../db/schema.js";
import { emailSchema } from "./email.js";
import { hashPassword } from "./password-crypto.js";
import { acceptsNewPassword, parsePasswordPolicy } from "./password-policy.js";
import { withSystemAudit } from "./system-audit.js";

// @@INSERT:imports@@

type BootstrapCode =
  "INVALID_CREDENTIALS" | "ALREADY_INITIALIZED" | "EMAIL_IN_USE" | "BOOTSTRAP_FAILED";

export class BootstrapError extends Error {
  constructor(readonly code: BootstrapCode) {
    super(code);
    this.name = "BootstrapError";
  }
}

export async function hasInitialAdministrator(database: AuthDatabase): Promise<boolean> {
  const [existing] = await database
    .select({ singleton: initialAdministrator.singleton })
    .from(initialAdministrator)
    .limit(1);
  // @@INSERT:inspect@@
  return existing !== undefined;
}

// En PostgreSQL el llamador operativo usa el adaptador reservado a table_owner.
export async function bootstrapInitialAdministrator(
  database: AuthDatabase,
  { email, password }: { email: unknown; password: unknown },
): Promise<{ userId: string }> {
  const identifier = emailSchema.safeParse(email);
  if (
    !identifier.success ||
    !acceptsNewPassword(password, identifier.data, parsePasswordPolicy())
  ) {
    throw new BootstrapError("INVALID_CREDENTIALS");
  }

  try {
    if (await hasInitialAdministrator(database)) throw new BootstrapError("ALREADY_INITIALIZED");

    const passwordHash = await hashPassword(password);
    const userId = randomUUID();
    const now = new Date();
    const requestId = randomUUID();
    return await withSystemAudit(
      database,
      { event: "bootstrap", actorId: null, requestId },
      async (tx) => {
        // @@INSERT:beforeIdentity@@
        const [user] = await tx
          .insert(users)
          .values({
            id: userId,
            canonicalIdentifier: identifier.data,
            status: "active",
            passwordHash,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoNothing({ target: users.canonicalIdentifier })
          .returning({ id: users.id });
        if (!user) throw new BootstrapError("EMAIL_IN_USE");

        const [authority] = await tx
          .insert(initialAdministrator)
          .values({ singleton: "initial", userId })
          .onConflictDoNothing({ target: initialAdministrator.singleton })
          .returning({ singleton: initialAdministrator.singleton });
        if (!authority) throw new BootstrapError("ALREADY_INITIALIZED");
        // @@INSERT:afterIdentity@@
        return { userId };
      },
    );
  } catch (error) {
    if (error instanceof BootstrapError) throw error;
    // Los errores del driver pueden contener SQL, parámetros o detalles de conexión.
    throw new BootstrapError("BOOTSTRAP_FAILED");
  }
}
