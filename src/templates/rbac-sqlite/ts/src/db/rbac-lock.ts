import { initialAdministrator } from "./schema.js";
import { sql } from "drizzle-orm";
import type { AuthDatabase } from "./session-write.js";
import type { db } from "./client.js";

// authDatabase ya ha adquirido la reserva de escritura con BEGIN IMMEDIATE.
export function lockAdministration(
  tx: Pick<AuthDatabase, "select"> & Partial<Pick<typeof db, "get">>,
): undefined {
  if (!tx.get || tx.get<{ foreign_keys: number }>(sql`PRAGMA foreign_keys`).foreign_keys !== 1)
    throw new Error("La escritura RBAC requiere integridad referencial.");
}

export const lockAffected: (tx: Pick<AuthDatabase, "select">, ids: string[]) => void = () => {};

export async function lockInstitution(tx: Parameters<typeof lockAdministration>[0]) {
  lockAdministration(tx);
  const [identity] = await tx.select().from(initialAdministrator);
  return identity?.userId;
}
