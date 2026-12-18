CREATE TABLE `rbac_admin_scopes` (
	`admin_role_id` text NOT NULL,
	`target_role_id` text NOT NULL,
	PRIMARY KEY(`admin_role_id`, `target_role_id`),
	FOREIGN KEY (`admin_role_id`) REFERENCES `rbac_roles`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`target_role_id`) REFERENCES `rbac_roles`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "rbac_distinct_roles" CHECK(admin_role_id <> target_role_id)
);
--> statement-breakpoint
CREATE INDEX `rbac_targets` ON `rbac_admin_scopes` (`target_role_id`);--> statement-breakpoint
CREATE TABLE `rbac_permissions` (
	`id` text PRIMARY KEY NOT NULL,
	`description` text NOT NULL,
	`principal_only` integer NOT NULL,
	`active` integer NOT NULL,
	CONSTRAINT "rbac_permission_flags" CHECK(active IN (0,1) AND principal_only IN (0,1)),
	CONSTRAINT "rbac_permission_id" CHECK(typeof(id) = 'text' AND instr(id,char(0)) = 0 AND id NOT GLOB '*[^a-z0-9.-]*' AND id GLOB '[a-z0-9]*.[a-z0-9]*' AND id NOT LIKE '%.%.%' AND id NOT LIKE '%--%' AND id NOT LIKE '%-.%' AND id NOT LIKE '%-'),
	CONSTRAINT "rbac_description" CHECK(typeof(description) = 'text' AND instr(description,char(0)) = 0 AND length(trim(description, char(9,10,11,12,13,32))) > 0)
) WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE `rbac_role_permissions` (
	`role_id` text NOT NULL,
	`permission_id` text NOT NULL,
	PRIMARY KEY(`role_id`, `permission_id`),
	FOREIGN KEY (`role_id`) REFERENCES `rbac_roles`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`permission_id`) REFERENCES `rbac_permissions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `rbac_permission_roles` ON `rbac_role_permissions` (`permission_id`,`role_id`);--> statement-breakpoint
CREATE TABLE `rbac_roles` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`is_principal` integer NOT NULL,
	CONSTRAINT "rbac_role_uuid" CHECK(typeof(id)='text' AND length(id) = 36 AND id GLOB '????????-????-????-????-????????????' AND length(replace(id, '-', '')) = 32 AND replace(id, '-', '') NOT GLOB '*[^0-9a-f]*' AND instr(id, char(0)) = 0),
	CONSTRAINT "rbac_role_flag" CHECK(is_principal IN (0,1)),
	CONSTRAINT "rbac_role_name" CHECK(typeof(name) = 'text' AND instr(name,char(0)) = 0 AND length(trim(name, char(9,10,11,12,13,32))) > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rbac_role_name_unique` ON `rbac_roles` (`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `rbac_role_kind` ON `rbac_roles` (`id`,`is_principal`);--> statement-breakpoint
CREATE UNIQUE INDEX `rbac_one_principal` ON `rbac_roles` (`is_principal`) WHERE is_principal;--> statement-breakpoint
CREATE TABLE `rbac_scope_permissions` (
	`admin_role_id` text NOT NULL,
	`target_role_id` text NOT NULL,
	`permission_id` text NOT NULL,
	PRIMARY KEY(`admin_role_id`, `target_role_id`, `permission_id`),
	FOREIGN KEY (`permission_id`) REFERENCES `rbac_permissions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`admin_role_id`,`target_role_id`) REFERENCES `rbac_admin_scopes`(`admin_role_id`,`target_role_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `rbac_permission_scopes` ON `rbac_scope_permissions` (`permission_id`,`admin_role_id`,`target_role_id`);--> statement-breakpoint
CREATE TABLE `rbac_user_roles` (
	`user_id` text NOT NULL,
	`role_id` text NOT NULL,
	`is_principal` integer NOT NULL,
	PRIMARY KEY(`user_id`, `role_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`role_id`,`is_principal`) REFERENCES `rbac_roles`(`id`,`is_principal`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rbac_one_holder` ON `rbac_user_roles` (`is_principal`) WHERE is_principal;--> statement-breakpoint
CREATE INDEX `rbac_holders` ON `rbac_user_roles` (`role_id`,`user_id`);--> statement-breakpoint
CREATE TABLE `__new_audit_log_system` (
	`id` text PRIMARY KEY NOT NULL,
	`event` text NOT NULL,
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
	CONSTRAINT "audit_system_event" CHECK(event IN ('login_succeeded','login_failed','logout','account_activated','password_changed','brute_force_detected','user_created','user_disabled','bootstrap','activation_token_issued','activation_token_consumed','activation_token_revoked','activation_token_expired','platform_admin_access_denied','initial_admin_password_recovered','platform_admin_abuse_detected','password_change_abuse_detected','permission_added','permission_retired','permission_reactivated','permission_description_changed','role_permission_removed','scope_permission_removed','principal_role_created','principal_permission_added')),
	CONSTRAINT "audit_system_correlation" CHECK(typeof(request_id) = 'text' AND length(request_id) BETWEEN 1 AND 128 AND request_id NOT GLOB '*[^A-Za-z0-9._:-]*' AND instr(request_id,char(0)) = 0)
) WITHOUT ROWID;
--> statement-breakpoint
INSERT INTO `__new_audit_log_system`("id", "event", "actor_id", "request_id", "created_at") SELECT "id", "event", "actor_id", "request_id", "created_at" FROM `audit_log_system`;--> statement-breakpoint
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
CREATE TRIGGER rbac_permission_identity BEFORE UPDATE ON rbac_permissions
WHEN NEW.id <> OLD.id OR NEW.principal_only <> OLD.principal_only
BEGIN SELECT RAISE(ABORT, 'Identidad de permiso inmutable'); END;
--> statement-breakpoint
CREATE TRIGGER rbac_permission_history BEFORE DELETE ON rbac_permissions
BEGIN SELECT RAISE(ABORT, 'Permiso histórico'); END;
--> statement-breakpoint
CREATE TRIGGER rbac_permission_replace BEFORE INSERT ON rbac_permissions
WHEN EXISTS (SELECT 1 FROM rbac_permissions WHERE id = NEW.id)
BEGIN SELECT RAISE(ABORT, 'Permiso histórico'); END;
