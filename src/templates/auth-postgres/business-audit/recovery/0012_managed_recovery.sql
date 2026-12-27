ALTER TABLE activation_tokens ADD COLUMN purpose text NOT NULL DEFAULT 'activation';
--> statement-breakpoint
ALTER TABLE activation_tokens ADD COLUMN issued_by text;
--> statement-breakpoint
ALTER TABLE activation_tokens ADD COLUMN method text NOT NULL DEFAULT 'password';
--> statement-breakpoint
ALTER TABLE users ADD COLUMN recovery_method text, DROP CONSTRAINT users_status, ADD CONSTRAINT users_status CHECK (status IN ('pending_activation', 'pending_recovery', 'active', 'disabled'));
--> statement-breakpoint
ALTER TABLE audit_log_system DROP CONSTRAINT audit_system_event, ADD CONSTRAINT audit_system_event CHECK (event IN ('recovery_issued','recovery_invalidated','recovery_completed','recovery_denied','login_succeeded','login_failed','logout','account_activated','password_changed','brute_force_detected','user_created','user_disabled','bootstrap','activation_token_issued','activation_token_consumed','activation_token_revoked','activation_token_expired','platform_admin_access_denied','initial_admin_password_recovered','platform_admin_abuse_detected','password_change_abuse_detected'));
--> statement-breakpoint
ALTER TABLE users ADD CONSTRAINT active_local_method CHECK (status <> 'active' OR (password_hash IS NOT NULL AND length(trim(password_hash)) > 0));
