ALTER TABLE activation_tokens ADD COLUMN purpose text NOT NULL DEFAULT 'activation';
--> statement-breakpoint
ALTER TABLE activation_tokens ADD COLUMN issued_by text;
--> statement-breakpoint
ALTER TABLE activation_tokens ADD COLUMN method text NOT NULL DEFAULT 'password';
--> statement-breakpoint
PRAGMA defer_foreign_keys=ON;
--> statement-breakpoint
CREATE TABLE `users_next` (
	`id` text PRIMARY KEY NOT NULL,
	`canonical_identifier` text NOT NULL,
	`status` text DEFAULT 'pending_activation' NOT NULL,
	`password_hash` text, recovery_method text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "users_status" CHECK(status IN ('pending_activation', 'pending_recovery', 'active', 'disabled')),
	CONSTRAINT "users_identifier_nonempty" CHECK(typeof(canonical_identifier) = 'text' AND length(trim(canonical_identifier)) > 0),
	CONSTRAINT "users_uuid" CHECK(length(id) = 36 AND id GLOB '????????-????-????-????-????????????' AND length(replace(id, '-', '')) = 32 AND replace(id, '-', '') NOT GLOB '*[^0-9a-f]*' AND instr(id, char(0)) = 0)
);
--> statement-breakpoint
INSERT INTO users_next SELECT id,canonical_identifier,status,password_hash,NULL,created_at,updated_at FROM users;
--> statement-breakpoint
DROP TABLE users;
--> statement-breakpoint
ALTER TABLE users_next RENAME TO users;
--> statement-breakpoint
CREATE UNIQUE INDEX users_canonical_identifier_unique ON users(canonical_identifier);
--> statement-breakpoint
CREATE TABLE `__new_audit_log_system` (
	`id` text PRIMARY KEY NOT NULL,
	`event` text NOT NULL,
	`resource_id` text,
	`role_id` text,
	`target_role_id` text,
	`permission_id` text,
	`target_user_id` text,
	`previous_value` text,
	`new_value` text,
	`actor_id` text,
	`request_id` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "audit_system_resource" CHECK((event NOT LIKE 'business.%' AND resource_id IS NULL)),
	CONSTRAINT "audit_system_event" CHECK(event IN ('external_identity_linked','external_identity_removed','external_identity_denied','recovery_issued','recovery_invalidated','recovery_completed','recovery_denied','login_succeeded','login_failed','logout','account_activated','password_changed','brute_force_detected','user_created','user_disabled','bootstrap','activation_token_issued','activation_token_consumed','activation_token_revoked','activation_token_expired','platform_admin_access_denied','initial_admin_password_recovered','platform_admin_abuse_detected','password_change_abuse_detected','permission_added','permission_retired','permission_reactivated','permission_description_changed','role_permission_removed','scope_permission_removed','principal_role_created','principal_permission_added','role_created','role_renamed','role_deleted','role_assigned','role_revoked','role_permission_added','scope_created','scope_deleted','scope_permission_added','user_reactivated','user_password_recovered','user_email_changed')),
	CONSTRAINT "audit_system_correlation" CHECK(typeof(request_id) = 'text' AND length(request_id) BETWEEN 1 AND 128 AND request_id NOT GLOB '*[^A-Za-z0-9._:-]*' AND instr(request_id,char(0)) = 0)
) WITHOUT ROWID;
--> statement-breakpoint
INSERT INTO `__new_audit_log_system`("id", "event", "resource_id", "role_id", "target_role_id", "permission_id", "target_user_id", "previous_value", "new_value", "actor_id", "request_id", "created_at") SELECT "id", "event", "resource_id", "role_id", "target_role_id", "permission_id", "target_user_id", "previous_value", "new_value", "actor_id", "request_id", "created_at" FROM `audit_log_system`;--> statement-breakpoint
DROP TABLE `audit_log_system`;--> statement-breakpoint
ALTER TABLE `__new_audit_log_system` RENAME TO `audit_log_system`;--> statement-breakpoint
CREATE INDEX `audit_system_request_idx` ON `audit_log_system` (`request_id`);--> statement-breakpoint
CREATE INDEX `audit_system_time_idx` ON `audit_log_system` (`created_at`);
--> statement-breakpoint
CREATE TRIGGER audit_system_no_update BEFORE UPDATE ON audit_log_system
BEGIN
  SELECT RAISE(ABORT, 'audit_log_system is append-only');
END;
--> statement-breakpoint
CREATE TRIGGER audit_system_no_delete BEFORE DELETE ON audit_log_system
BEGIN
  SELECT RAISE(ABORT, 'audit_log_system is append-only');
END;
--> statement-breakpoint
CREATE TRIGGER audit_system_no_replace BEFORE INSERT ON audit_log_system
WHEN EXISTS (SELECT 1 FROM audit_log_system WHERE id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'audit_log_system is append-only');
END;
--> statement-breakpoint
CREATE TEMP TABLE verify_recovery_fk (violations INTEGER CHECK(violations=0));
--> statement-breakpoint
INSERT INTO verify_recovery_fk SELECT count(*) FROM pragma_foreign_key_check;
--> statement-breakpoint
DROP TABLE verify_recovery_fk;
--> statement-breakpoint
PRAGMA defer_foreign_keys=OFF;
--> statement-breakpoint
CREATE TRIGGER active_local_insert BEFORE INSERT ON users WHEN NEW.status='active' AND coalesce(length(trim(NEW.password_hash)),0)=0 BEGIN SELECT RAISE(ABORT,'Missing local credential'); END;
--> statement-breakpoint
CREATE TRIGGER active_local_update BEFORE UPDATE ON users WHEN NEW.status='active' AND coalesce(length(trim(NEW.password_hash)),0)=0 BEGIN SELECT RAISE(ABORT,'Missing local credential'); END;
