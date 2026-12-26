CREATE TABLE "external_identities" (
	"user_id" uuid NOT NULL,
	"issuer" text NOT NULL,
	"subject" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "external_issuer" CHECK (issuer = 'https://accounts.google.com'),
	CONSTRAINT "external_subject_format" CHECK (subject ~ '^[!-~]{1,255}$')
);
--> statement-breakpoint
ALTER TABLE "audit_log_system" DROP CONSTRAINT "audit_system_event";--> statement-breakpoint
ALTER TABLE "external_identities" ADD CONSTRAINT "external_identities_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "external_subject" ON "external_identities" USING btree ("issuer","subject");--> statement-breakpoint
CREATE UNIQUE INDEX "external_user" ON "external_identities" USING btree ("user_id","issuer");--> statement-breakpoint
ALTER TABLE "audit_log_system" ADD CONSTRAINT "audit_system_event" CHECK (event IN ('external_identity_linked','external_identity_removed','external_identity_denied','login_succeeded','login_failed','logout','account_activated','password_changed','brute_force_detected','user_created','user_disabled','bootstrap','activation_token_issued','activation_token_consumed','activation_token_revoked','activation_token_expired','platform_admin_access_denied','initial_admin_password_recovered','platform_admin_abuse_detected','password_change_abuse_detected','permission_added','permission_retired','permission_reactivated','permission_description_changed','role_permission_removed','scope_permission_removed','principal_role_created','principal_permission_added','role_created','role_renamed','role_deleted','role_assigned','role_revoked','role_permission_added','scope_created','scope_deleted','scope_permission_added','user_reactivated','user_password_recovered','user_email_changed'));
--> statement-breakpoint
REVOKE ALL ON external_identities FROM PUBLIC, app_exec;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON external_identities TO app_exec;
--> statement-breakpoint
-- Mientras el alta y la recuperación exijan una contraseña local.
ALTER TABLE users ADD CONSTRAINT active_local_method
  CHECK (status <> 'active' OR (password_hash IS NOT NULL AND length(trim(password_hash)) > 0));
