import { randomUUID } from "node:crypto";
import { hashPassword } from "../src/auth/password-crypto.js";
import { users, initialAdministrator } from "../src/db/schema.js";

import { seedHistoricalAudit } from "./sqlite-fixture.js";

// La prueba de recuperación comienza en 0005, antes de existir el catálogo.
export function historicalBootstrap(client) {
  return async (db, { email, password }) => {
    const userId = randomUUID();
    const now = new Date();
    await db.insert(users).values({
      id: userId,
      status: "active",
      canonicalIdentifier: email,
      passwordHash: await hashPassword(password),
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(initialAdministrator).values({ singleton: "initial", userId });
    seedHistoricalAudit(client, "bootstrap", null, randomUUID());
    return { userId };
  };
}
