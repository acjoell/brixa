DROP TABLE oidc_attempts;
--> statement-breakpoint
CREATE TABLE `oidc_attempts` (
	`state_hash` text PRIMARY KEY NOT NULL,
	`browser_hash` text NOT NULL,
	`nonce` text NOT NULL,
	`purpose` text NOT NULL,
	`user_id` text,
	`session_hash` text, link_digest text,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "oidc_purpose" CHECK((purpose = 'login' AND user_id IS NULL AND session_hash IS NULL) OR (purpose IN ('link','first','verified') AND user_id IS NOT NULL AND session_hash IS NOT NULL) OR (purpose = 'enroll' AND session_hash IS NULL)),
	CONSTRAINT "oidc_hashes" CHECK(length(state_hash) = 64 AND length(browser_hash) = 64 AND (session_hash IS NULL OR length(session_hash) = 64))
);
--> statement-breakpoint
CREATE INDEX `oidc_expiry` ON `oidc_attempts` (`expires_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `oidc_browser` ON `oidc_attempts` (`browser_hash`);
--> statement-breakpoint
DROP TRIGGER active_local_insert;
--> statement-breakpoint
DROP TRIGGER active_local_update;
--> statement-breakpoint
CREATE TRIGGER guard_user_INSERT BEFORE INSERT ON users
WHEN NEW.status='active' AND coalesce(length(trim(NEW.password_hash)),0)=0
 AND (EXISTS(SELECT 1 FROM initial_administrator WHERE user_id=NEW.id)
 OR NOT EXISTS(SELECT 1 FROM external_identities WHERE user_id=NEW.id))
BEGIN SELECT RAISE(ABORT,'Missing credential'); END;
--> statement-breakpoint
CREATE TRIGGER guard_user_UPDATE BEFORE UPDATE ON users
WHEN NEW.status='active' AND coalesce(length(trim(NEW.password_hash)),0)=0
 AND (EXISTS(SELECT 1 FROM initial_administrator WHERE user_id=NEW.id)
 OR NOT EXISTS(SELECT 1 FROM external_identities WHERE user_id=NEW.id))
BEGIN SELECT RAISE(ABORT,'Missing credential'); END;
--> statement-breakpoint
CREATE TRIGGER guard_external_UPDATE AFTER UPDATE ON external_identities WHEN EXISTS(SELECT 1 FROM users WHERE id=OLD.user_id AND status='active' AND coalesce(length(trim(password_hash)),0)=0) AND NOT EXISTS(SELECT 1 FROM external_identities WHERE user_id=OLD.user_id) BEGIN SELECT RAISE(ABORT,'Missing credential'); END;
--> statement-breakpoint
CREATE TRIGGER guard_external_DELETE AFTER DELETE ON external_identities WHEN EXISTS(SELECT 1 FROM users WHERE id=OLD.user_id AND status='active' AND coalesce(length(trim(password_hash)),0)=0) AND NOT EXISTS(SELECT 1 FROM external_identities WHERE user_id=OLD.user_id) BEGIN SELECT RAISE(ABORT,'Missing credential'); END;
--> statement-breakpoint
CREATE TRIGGER guard_external_replace BEFORE INSERT ON external_identities WHEN EXISTS(SELECT 1 FROM external_identities WHERE subject=NEW.subject AND user_id<>NEW.user_id) BEGIN SELECT RAISE(ABORT,'Identity conflict'); END;
