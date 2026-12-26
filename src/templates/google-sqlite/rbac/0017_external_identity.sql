CREATE TABLE `external_identities` (
	`user_id` text NOT NULL,
	`issuer` text NOT NULL,
	`subject` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "external_issuer" CHECK(issuer = 'https://accounts.google.com'),
	CONSTRAINT "external_subject_format" CHECK(typeof(subject) = 'text' AND length(subject) BETWEEN 1 AND 255 AND subject NOT GLOB '*[^!-~]*' AND instr(subject, char(0)) = 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `external_subject` ON `external_identities` (`issuer`,`subject`);--> statement-breakpoint
CREATE UNIQUE INDEX `external_user` ON `external_identities` (`user_id`,`issuer`);--> statement-breakpoint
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
	CONSTRAINT "audit_system_event" CHECK(event IN ('external_identity_linked','external_identity_removed','external_identity_denied','login_succeeded','login_failed','logout','account_activated','password_changed','brute_force_detected','user_created','user_disabled','bootstrap','activation_token_issued','activation_token_consumed','activation_token_revoked','activation_token_expired','platform_admin_access_denied','initial_admin_password_recovered','platform_admin_abuse_detected','password_change_abuse_detected','permission_added','permission_retired','permission_reactivated','permission_description_changed','role_permission_removed','scope_permission_removed','principal_role_created','principal_permission_added','role_created','role_renamed','role_deleted','role_assigned','role_revoked','role_permission_added','scope_created','scope_deleted','scope_permission_added','user_reactivated','user_password_recovered','user_email_changed')),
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
-- Evitar reconstruir users y sus referencias para una regla temporal.
CREATE TRIGGER active_local_insert BEFORE INSERT ON users
WHEN NEW.status = 'active' AND coalesce(length(trim(NEW.password_hash)),0) = 0
BEGIN SELECT RAISE(ABORT, 'Missing local credential'); END;
--> statement-breakpoint
CREATE TRIGGER active_local_update BEFORE UPDATE OF status, password_hash ON users
WHEN NEW.status = 'active' AND coalesce(length(trim(NEW.password_hash)),0) = 0
BEGIN SELECT RAISE(ABORT, 'Missing local credential'); END;
