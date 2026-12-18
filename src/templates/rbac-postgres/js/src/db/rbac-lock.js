import { eq, sql } from "drizzle-orm";

import { users, initialAdministrator } from "./schema.js";

export function lockAdministration(tx) {
  return lockInstitution(tx, true);
}

export async function lockInstitution(tx, local = false) {
  if (!tx.execute) throw new Error("Se requiere una transacción PostgreSQL.");
  await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL READ COMMITTED`);
  if (local)
    await tx.execute(sql`LOCK TABLE public.initial_administrator IN SHARE ROW EXCLUSIVE MODE`);
  const [principal] = await tx
    .select({ id: users.id })
    .from(users)
    .innerJoin(initialAdministrator, eq(initialAdministrator.userId, users.id))
    .for("no key update", { of: users });
  return principal?.id;
}

export async function lockAffected(tx, ids) {
  for (const id of ids) {
    await tx.select({ id: users.id }).from(users).where(eq(users.id, id)).for("no key update");
  }
}
