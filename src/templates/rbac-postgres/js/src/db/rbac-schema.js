import { sql } from "drizzle-orm";
import {
  pgTable,
  boolean,
  uuid,
  text,
  check,
  index,
  uniqueIndex,
  primaryKey,
  foreignKey,
} from "drizzle-orm/pg-core";
import { users } from "./schema.js";

export const roles = pgTable(
  "rbac_roles",
  {
    id: uuid("id").primaryKey().notNull(),
    name: text("name").notNull(),
    isPrincipal: boolean("is_principal").notNull().default(false),
  },
  (t) => [
    check("rbac_role_name", sql`name ~ '[^[:space:]]'`),
    uniqueIndex("rbac_role_name_unique").on(t.name),
    uniqueIndex("rbac_role_kind").on(t.id, t.isPrincipal),
    uniqueIndex("rbac_one_principal")
      .on(t.isPrincipal)
      .where(sql`is_principal`),
  ],
);

export const permissions = pgTable(
  "rbac_permissions",
  {
    id: text("id").primaryKey().notNull(),
    description: text("description").notNull(),
    principalOnly: boolean("principal_only").notNull(),
    active: boolean("active").notNull(),
  },
  () => [
    check(
      "rbac_permission_id",
      sql`id COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*[.][a-z0-9]+(-[a-z0-9]+)*$'`,
    ),
    check("rbac_description", sql`description ~ '[^[:space:]]'`),
  ],
);

export const userRoles = pgTable(
  "rbac_user_roles",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    roleId: uuid("role_id").notNull(),
    isPrincipal: boolean("is_principal").notNull().default(false),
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

export const rolePermissions = pgTable(
  "rbac_role_permissions",
  {
    roleId: uuid("role_id")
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

export const adminScopes = pgTable(
  "rbac_admin_scopes",
  {
    adminRoleId: uuid("admin_role_id")
      .notNull()
      .references(() => roles.id),
    targetRoleId: uuid("target_role_id")
      .notNull()
      .references(() => roles.id),
  },
  (t) => [
    primaryKey({ columns: [t.adminRoleId, t.targetRoleId] }),
    check("rbac_distinct_roles", sql`admin_role_id <> target_role_id`),
    index("rbac_targets").on(t.targetRoleId),
  ],
);

export const scopePermissions = pgTable(
  "rbac_scope_permissions",
  {
    adminRoleId: uuid("admin_role_id").notNull(),
    targetRoleId: uuid("target_role_id").notNull(),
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
