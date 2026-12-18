import { eq, sql } from "drizzle-orm";
import type { AuthDatabase } from "./session-write.js";
import { users, initialAdministrator } from "./schema.js";

type Transaction = Pick<AuthDatabase, "select"> & Partial<Pick<AuthDatabase, "execute">>;

export function lockAdministration(tx: Transaction) {
  return lockInstitution(tx, true);
}

export async function lockInstitution(tx: Transaction, local = false) {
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

export async function lockAffected(tx: Transaction, ids: string[]) {
  for (const id of ids) {
    await tx.select({ id: users.id }).from(users).where(eq(users.id, id)).for("no key update");
  }
}
