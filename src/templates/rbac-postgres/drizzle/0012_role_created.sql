ALTER TABLE "audit_log_system" DROP CONSTRAINT "audit_system_event";
--> statement-breakpoint
ALTER TABLE "audit_log_system" ADD CONSTRAINT "audit_system_event" CHECK (event IN ('login_succeeded','login_failed','logout','account_activated','password_changed','brute_force_detected','user_created','user_disabled','bootstrap','activation_token_issued','activation_token_consumed','activation_token_revoked','activation_token_expired','platform_admin_access_denied','initial_admin_password_recovered','platform_admin_abuse_detected','password_change_abuse_detected','permission_added','permission_retired','permission_reactivated','permission_description_changed','role_permission_removed','scope_permission_removed','principal_role_created','principal_permission_added','role_created'));
--> statement-breakpoint
ALTER TABLE public.rbac_roles ALTER COLUMN is_principal SET DEFAULT false;
--> statement-breakpoint
GRANT INSERT (id, name) ON public.rbac_roles TO app_exec;
