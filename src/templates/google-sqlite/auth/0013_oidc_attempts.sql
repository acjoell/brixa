CREATE TABLE `oidc_attempts` (
	`state_hash` text PRIMARY KEY NOT NULL,
	`browser_hash` text NOT NULL,
	`nonce` text NOT NULL,
	`purpose` text NOT NULL,
	`user_id` text,
	`session_hash` text,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "oidc_purpose" CHECK((purpose = 'login' AND user_id IS NULL AND session_hash IS NULL) OR (purpose = 'link' AND user_id IS NOT NULL AND session_hash IS NOT NULL)),
	CONSTRAINT "oidc_hashes" CHECK(length(state_hash) = 64 AND length(browser_hash) = 64 AND (session_hash IS NULL OR length(session_hash) = 64))
);
--> statement-breakpoint
CREATE INDEX `oidc_expiry` ON `oidc_attempts` (`expires_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `oidc_browser` ON `oidc_attempts` (`browser_hash`);
