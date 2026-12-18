CREATE TABLE "rbac_admin_scopes" (
	"admin_role_id" uuid NOT NULL,
	"target_role_id" uuid NOT NULL,
	CONSTRAINT "rbac_admin_scopes_admin_role_id_target_role_id_pk" PRIMARY KEY("admin_role_id","target_role_id"),
	CONSTRAINT "rbac_distinct_roles" CHECK (admin_role_id <> target_role_id)
);
--> statement-breakpoint
CREATE TABLE "rbac_permissions" (
	"id" text PRIMARY KEY NOT NULL,
	"description" text NOT NULL,
	"principal_only" boolean NOT NULL,
	"active" boolean NOT NULL,
	CONSTRAINT "rbac_permission_id" CHECK (id COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*[.][a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "rbac_description" CHECK (description ~ '[^[:space:]]')
);
--> statement-breakpoint
CREATE TABLE "rbac_role_permissions" (
	"role_id" uuid NOT NULL,
	"permission_id" text NOT NULL,
	CONSTRAINT "rbac_role_permissions_role_id_permission_id_pk" PRIMARY KEY("role_id","permission_id")
);
--> statement-breakpoint
CREATE TABLE "rbac_roles" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"is_principal" boolean NOT NULL,
	CONSTRAINT "rbac_role_name" CHECK (name ~ '[^[:space:]]')
);
--> statement-breakpoint
CREATE TABLE "rbac_scope_permissions" (
	"admin_role_id" uuid NOT NULL,
	"target_role_id" uuid NOT NULL,
	"permission_id" text NOT NULL,
	CONSTRAINT "rbac_scope_permissions_admin_role_id_target_role_id_permission_id_pk" PRIMARY KEY("admin_role_id","target_role_id","permission_id")
);
--> statement-breakpoint
CREATE TABLE "rbac_user_roles" (
	"user_id" uuid NOT NULL,
	"role_id" uuid NOT NULL,
	"is_principal" boolean NOT NULL,
	CONSTRAINT "rbac_user_roles_user_id_role_id_pk" PRIMARY KEY("user_id","role_id")
);
--> statement-breakpoint
ALTER TABLE "audit_log_system" DROP CONSTRAINT "audit_system_event";--> statement-breakpoint
ALTER TABLE "audit_log_system" ADD COLUMN "role_id" uuid;--> statement-breakpoint
ALTER TABLE "audit_log_system" ADD COLUMN "target_role_id" uuid;--> statement-breakpoint
ALTER TABLE "audit_log_system" ADD COLUMN "permission_id" text;--> statement-breakpoint
ALTER TABLE "audit_log_system" ADD COLUMN "target_user_id" uuid;--> statement-breakpoint
ALTER TABLE "audit_log_system" ADD COLUMN "previous_value" text;--> statement-breakpoint
ALTER TABLE "audit_log_system" ADD COLUMN "new_value" text;--> statement-breakpoint
ALTER TABLE "rbac_admin_scopes" ADD CONSTRAINT "rbac_admin_scopes_admin_role_id_rbac_roles_id_fk" FOREIGN KEY ("admin_role_id") REFERENCES "public"."rbac_roles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rbac_admin_scopes" ADD CONSTRAINT "rbac_admin_scopes_target_role_id_rbac_roles_id_fk" FOREIGN KEY ("target_role_id") REFERENCES "public"."rbac_roles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rbac_role_permissions" ADD CONSTRAINT "rbac_role_permissions_role_id_rbac_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."rbac_roles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rbac_role_permissions" ADD CONSTRAINT "rbac_role_permissions_permission_id_rbac_permissions_id_fk" FOREIGN KEY ("permission_id") REFERENCES "public"."rbac_permissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rbac_scope_permissions" ADD CONSTRAINT "rbac_scope_permissions_permission_id_rbac_permissions_id_fk" FOREIGN KEY ("permission_id") REFERENCES "public"."rbac_permissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rbac_scope_permissions" ADD CONSTRAINT "rbac_scope_fk" FOREIGN KEY ("admin_role_id","target_role_id") REFERENCES "public"."rbac_admin_scopes"("admin_role_id","target_role_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rbac_user_roles" ADD CONSTRAINT "rbac_user_roles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "rbac_role_kind" ON "rbac_roles" USING btree ("id","is_principal");--> statement-breakpoint
ALTER TABLE "rbac_user_roles" ADD CONSTRAINT "rbac_user_role_kind_fk" FOREIGN KEY ("role_id","is_principal") REFERENCES "public"."rbac_roles"("id","is_principal") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "rbac_targets" ON "rbac_admin_scopes" USING btree ("target_role_id");--> statement-breakpoint
CREATE INDEX "rbac_permission_roles" ON "rbac_role_permissions" USING btree ("permission_id","role_id");--> statement-breakpoint
CREATE UNIQUE INDEX "rbac_role_name_unique" ON "rbac_roles" USING btree ("name");--> statement-breakpoint
CREATE UNIQUE INDEX "rbac_one_principal" ON "rbac_roles" USING btree ("is_principal") WHERE is_principal;--> statement-breakpoint
CREATE INDEX "rbac_permission_scopes" ON "rbac_scope_permissions" USING btree ("permission_id","admin_role_id","target_role_id");--> statement-breakpoint
CREATE UNIQUE INDEX "rbac_one_holder" ON "rbac_user_roles" USING btree ("is_principal") WHERE is_principal;--> statement-breakpoint
CREATE INDEX "rbac_holders" ON "rbac_user_roles" USING btree ("role_id","user_id");--> statement-breakpoint
ALTER TABLE "audit_log_system" ADD CONSTRAINT "audit_system_event" CHECK (event IN ('login_succeeded','login_failed','logout','account_activated','password_changed','brute_force_detected','user_created','user_disabled','bootstrap','activation_token_issued','activation_token_consumed','activation_token_revoked','activation_token_expired','platform_admin_access_denied','initial_admin_password_recovered','platform_admin_abuse_detected','password_change_abuse_detected','permission_added','permission_retired','permission_reactivated','permission_description_changed','role_permission_removed','scope_permission_removed','principal_role_created','principal_permission_added'));
--> statement-breakpoint
CREATE FUNCTION public.rbac_keep_permission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Identidad de permiso inmutable';
END; $$;
--> statement-breakpoint
CREATE TRIGGER rbac_permission_history BEFORE DELETE OR UPDATE OF id, principal_only
ON public.rbac_permissions FOR EACH ROW EXECUTE FUNCTION public.rbac_keep_permission();
--> statement-breakpoint
REVOKE ALL ON public.rbac_roles, public.rbac_permissions, public.rbac_user_roles,
  public.rbac_role_permissions, public.rbac_admin_scopes, public.rbac_scope_permissions FROM PUBLIC, app_exec;
--> statement-breakpoint
GRANT SELECT ON public.rbac_roles, public.rbac_permissions, public.rbac_user_roles,
  public.rbac_role_permissions, public.rbac_admin_scopes, public.rbac_scope_permissions TO app_exec;
