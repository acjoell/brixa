import { randomUUID } from "node:crypto";

import { seedHistoricalAudit } from "./sqlite-fixture.js";

// La prueba de recuperación comienza en 0005, antes de los campos de recuperación.
export function historicalBootstrap(client) {
  return (userId, email, hash, principal) => {
    const now = Date.now();
    client
      .prepare(
        "INSERT INTO users(id, canonical_identifier, status, password_hash, created_at, updated_at) VALUES(?, ?, 'active', ?, ?, ?)",
      )
      .run(userId, email, hash, now, now);
    if (principal) {
      client
        .prepare("INSERT INTO initial_administrator(singleton,user_id) VALUES('initial',?)")
        .run(userId);
      seedHistoricalAudit(client, "bootstrap", null, randomUUID());
    }
  };
}
