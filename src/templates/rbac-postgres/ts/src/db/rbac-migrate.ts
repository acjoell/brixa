import type pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./schema.js";
import { synchronizeCatalog } from "../rbac/authority.js";

export async function checkInstallation(client: pg.Client) {
  const { rows } = await client.query(`
    SELECT to_regclass('public.users') IS NOT NULL AS auth,
           to_regclass('public.rbac_permissions') IS NOT NULL AS rbac,
           to_regclass('drizzle.__drizzle_migrations') IS NOT NULL AS history`);
  const { auth, rbac, history } = rows[0];
  if (!auth && !rbac && !history) return;
  if (
    !auth ||
    !rbac ||
    !history ||
    !(
      await client.query(
        "SELECT 1 FROM drizzle.__drizzle_migrations WHERE created_at = $1",
        [1797485412493],
      )
    ).rowCount
  )
    throw new Error("No se admite convertir una instalación Auth a RBAC.");
}

export async function synchronize(client: pg.Client) {
  await synchronizeCatalog(drizzle(client, { schema }));
}
