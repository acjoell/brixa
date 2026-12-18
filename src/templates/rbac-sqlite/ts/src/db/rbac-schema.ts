import { sql } from "drizzle-orm";
import {
  sqliteTable,
  integer,
  text,
  check,
  index,
  uniqueIndex,
  primaryKey,
  foreignKey,
} from "drizzle-orm/sqlite-core";
import { users } from "./schema.js";
const flag = (name: string) => integer(name, { mode: "boolean" });

export const roles = sqliteTable(
  "rbac_roles",
  {
    id: text("id").primaryKey().notNull(),
    name: text("name").notNull(),
    isPrincipal: flag("is_principal").notNull(),
  },
  (t) => [
    check(
      "rbac_role_uuid",
      sql`typeof(id)='text' AND length(id) = 36 AND id GLOB '????????-????-????-????-????????????' AND length(replace(id, '-', '')) = 32 AND replace(id, '-', '') NOT GLOB '*[^0-9a-f]*' AND instr(id, char(0)) = 0`,
    ),
    check("rbac_role_flag", sql`is_principal IN (0,1)`),
    check(
      "rbac_role_name",
      sql`typeof(name) = 'text' AND instr(name,char(0)) = 0 AND length(trim(name, char(9,10,11,12,13,32))) > 0`,
    ),
    uniqueIndex("rbac_role_name_unique").on(t.name),
    uniqueIndex("rbac_role_kind").on(t.id, t.isPrincipal),
    uniqueIndex("rbac_one_principal")
      .on(t.isPrincipal)
      .where(sql`is_principal`),
  ],
);

export const permissions = sqliteTable(
  "rbac_permissions",
  {
    id: text("id").primaryKey().notNull(),
    description: text("description").notNull(),
    principalOnly: flag("principal_only").notNull(),
    active: flag("active").notNull(),
  },
  () => [
    check("rbac_permission_flags", sql`active IN (0,1) AND principal_only IN (0,1)`),
    check(
      "rbac_permission_id",
      sql`typeof(id) = 'text' AND instr(id,char(0)) = 0 AND id NOT GLOB '*[^a-z0-9.-]*' AND id GLOB '[a-z0-9]*.[a-z0-9]*' AND id NOT LIKE '%.%.%' AND id NOT LIKE '%--%' AND id NOT LIKE '%-.%' AND id NOT LIKE '%-'`,
    ),
    check(
      "rbac_description",
      sql`typeof(description) = 'text' AND instr(description,char(0)) = 0 AND length(trim(description, char(9,10,11,12,13,32))) > 0`,
    ),
  ],
);

export const userRoles = sqliteTable(
  "rbac_user_roles",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    roleId: text("role_id").notNull(),
    isPrincipal: flag("is_principal").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.roleId] }),
    foreignKey({
      name: "rbac_user_role_kind_fk",
      columns: [t.roleId, t.isPrincipal],
      foreignColumns: [roles.id, roles.isPrincipal],
    }),
    uniqueIndex("rbac_one_holder")
      .on(t.isPrincipal)
      .where(sql`is_principal`),
    index("rbac_holders").on(t.roleId, t.userId),
  ],
);

export const rolePermissions = sqliteTable(
  "rbac_role_permissions",
  {
    roleId: text("role_id")
      .notNull()
      .references(() => roles.id),
    permissionId: text("permission_id")
      .notNull()
      .references(() => permissions.id),
  },
  (t) => [
    primaryKey({ columns: [t.roleId, t.permissionId] }),
    index("rbac_permission_roles").on(t.permissionId, t.roleId),
  ],
);

export const adminScopes = sqliteTable(
  "rbac_admin_scopes",
  {
    adminRoleId: text("admin_role_id")
      .notNull()
      .references(() => roles.id),
    targetRoleId: text("target_role_id")
      .notNull()
      .references(() => roles.id),
  },
  (t) => [
    primaryKey({ columns: [t.adminRoleId, t.targetRoleId] }),
    check("rbac_distinct_roles", sql`admin_role_id <> target_role_id`),
    index("rbac_targets").on(t.targetRoleId),
  ],
);

export const scopePermissions = sqliteTable(
  "rbac_scope_permissions",
  {
    adminRoleId: text("admin_role_id").notNull(),
    targetRoleId: text("target_role_id").notNull(),
    permissionId: text("permission_id")
      .notNull()
      .references(() => permissions.id),
  },
  (t) => [
    primaryKey({ columns: [t.adminRoleId, t.targetRoleId, t.permissionId] }),
    foreignKey({
      name: "rbac_scope_fk",
      columns: [t.adminRoleId, t.targetRoleId],
      foreignColumns: [adminScopes.adminRoleId, adminScopes.targetRoleId],
    }),
    index("rbac_permission_scopes").on(t.permissionId, t.adminRoleId, t.targetRoleId),
  ],
);
