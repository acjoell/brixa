CREATE TABLE `totp_backups` (
	`digest` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`version` text NOT NULL,
	`reservation` text,
	`until` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `totp_backup_user` ON `totp_backups` (`user_id`);--> statement-breakpoint
CREATE TABLE `totp_challenges` (
	`digest` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`version` text NOT NULL,
	`method` text NOT NULL,
	`transport` text NOT NULL,
	`purpose` text NOT NULL,
	`binding` text,
	`pending` text,
	`expires` integer NOT NULL,
	`tries` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "totp_attempts" CHECK(tries between 0 and 5),
	CONSTRAINT "totp_context" CHECK(method in ('password','google') and transport in ('cookie','bearer') and purpose in ('login','setup','replace','restore','emergency'))
);
--> statement-breakpoint
CREATE INDEX `totp_user` ON `totp_challenges` (`user_id`);--> statement-breakpoint
CREATE INDEX `totp_expiry` ON `totp_challenges` (`expires`);--> statement-breakpoint
CREATE TABLE `totp_factors` (
	`user_id` text PRIMARY KEY NOT NULL,
	`version` text NOT NULL,
	`key_id` text NOT NULL,
	`sealed` text,
	`last_step` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "totp_state" CHECK((sealed is null and last_step = -1) or (sealed is not null and last_step >= 0))
);
