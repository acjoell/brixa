import { sql } from "drizzle-orm";
import type { AuthDatabase } from "./session-write.js";

// Drizzle incluye columnas omitidas con DEFAULT. app_exec solo puede insertar id y name.
export async function insertOrdinaryRole(
  tx: Pick<AuthDatabase, "insert"> & Partial<Pick<AuthDatabase, "execute">>,
  id: string,
  name: string,
) {
  if (!tx.execute) throw new Error("Se requiere una transacción PostgreSQL.");
  const result = await tx.execute(sql`INSERT INTO public.rbac_roles (id,name)
    VALUES (${id},${name}) ON CONFLICT (name) DO NOTHING RETURNING id`);
  return result.rowCount === 1;
}

export async function assignOrdinaryRole(
  tx: Pick<AuthDatabase, "insert"> & Partial<Pick<AuthDatabase, "execute">>,
  userId: string,
  roleId: string,
) {
  if (!tx.execute) throw new Error("Se requiere una transacción PostgreSQL.");
  await tx.execute(
    sql`INSERT INTO public.rbac_user_roles (user_id,role_id) VALUES (${userId},${roleId})`,
  );
}
