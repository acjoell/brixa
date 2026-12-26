CREATE TABLE "oidc_attempts" (
	"state_hash" text PRIMARY KEY NOT NULL,
	"browser_hash" text NOT NULL,
	"nonce" text NOT NULL,
	"purpose" text NOT NULL,
	"user_id" uuid,
	"session_hash" text,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "oidc_purpose" CHECK ((purpose = 'login' AND user_id IS NULL AND session_hash IS NULL) OR (purpose = 'link' AND user_id IS NOT NULL AND session_hash IS NOT NULL)),
	CONSTRAINT "oidc_hashes" CHECK (length(state_hash) = 64 AND length(browser_hash) = 64 AND (session_hash IS NULL OR length(session_hash) = 64))
);
--> statement-breakpoint
ALTER TABLE "oidc_attempts" ADD CONSTRAINT "oidc_attempts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "oidc_expiry" ON "oidc_attempts" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "oidc_browser" ON "oidc_attempts" USING btree ("browser_hash");
--> statement-breakpoint
REVOKE ALL ON oidc_attempts FROM PUBLIC, app_exec;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON oidc_attempts TO app_exec;
