import { initialAdministrator } from "./schema.js";
import { sql } from "drizzle-orm";

// authDatabase ya ha adquirido la reserva de escritura con BEGIN IMMEDIATE.
export function lockAdministration(tx) {
  if (!tx.get || tx.get(sql`PRAGMA foreign_keys`).foreign_keys !== 1)
    throw new Error("La escritura RBAC requiere integridad referencial.");
}

export const lockAffected = () => {};

export async function lockInstitution(tx) {
  lockAdministration(tx);
  const [identity] = await tx.select().from(initialAdministrator);
  return identity?.userId;
}
