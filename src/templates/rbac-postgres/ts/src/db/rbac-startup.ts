import { db, pool } from "./client.js";
import { checkCatalog } from "../rbac/state.js";

export async function checkRbacStartup() {
  await db.transaction(
    async (tx) => {
      await checkCatalog(tx);
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

export async function checkRbacPrivileges() {
  const { rows } = await pool.query(`
    SELECT count(*) = 6 AS allowed FROM pg_class
    WHERE relnamespace = 'public'::regnamespace AND relkind='r'
      AND relname IN ('rbac_permissions','rbac_user_roles','rbac_roles','rbac_role_permissions','rbac_admin_scopes','rbac_scope_permissions')
      AND relowner='table_owner'::regrole AND has_table_privilege(oid,'SELECT')
      AND NOT has_table_privilege(oid,'TRUNCATE,TRIGGER,MAINTAIN,DELETE WITH GRANT OPTION')
      AND has_table_privilege(oid,'DELETE') = (relname <> 'rbac_permissions')
      AND NOT has_any_column_privilege(oid,'REFERENCES,SELECT WITH GRANT OPTION,INSERT WITH GRANT OPTION,UPDATE WITH GRANT OPTION')
      AND NOT EXISTS (
        SELECT FROM pg_attribute a WHERE a.attrelid=pg_class.oid AND a.attnum>0 AND NOT a.attisdropped
          AND (has_column_privilege(a.attrelid,a.attnum,'INSERT') <>
                 (relname <> 'rbac_permissions' AND a.attname <> 'is_principal')
            OR has_column_privilege(a.attrelid,a.attnum,'UPDATE') <>
                 (relname='rbac_roles' AND a.attname='name')))
      AND (relname NOT IN ('rbac_roles','rbac_user_roles') OR EXISTS (
        SELECT FROM pg_attrdef d JOIN pg_attribute a
          ON a.attrelid=d.adrelid AND a.attnum=d.adnum
          WHERE d.adrelid=pg_class.oid AND a.attname='is_principal'
            AND pg_get_expr(d.adbin,d.adrelid)='false'))`);
  if (rows[0]?.allowed !== true) throw new Error("Privilegios PostgreSQL incompatibles con RBAC.");
}
