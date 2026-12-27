CREATE TABLE "totp_backups" (
	"digest" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"version" text NOT NULL,
	"reservation" text,
	"until" integer
);
--> statement-breakpoint
CREATE TABLE "totp_challenges" (
	"digest" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"version" text NOT NULL,
	"method" text NOT NULL,
	"transport" text NOT NULL,
	"purpose" text NOT NULL,
	"binding" text,
	"pending" text,
	"expires" integer NOT NULL,
	"tries" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "totp_attempts" CHECK (tries between 0 and 5),
	CONSTRAINT "totp_context" CHECK (method in ('password','google') and transport in ('cookie','bearer') and purpose in ('login','setup','replace','restore','emergency'))
);
--> statement-breakpoint
CREATE TABLE "totp_factors" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"version" text NOT NULL,
	"key_id" text NOT NULL,
	"sealed" text,
	"last_step" integer NOT NULL,
	CONSTRAINT "totp_state" CHECK ((sealed is null and last_step = -1) or (sealed is not null and last_step >= 0))
);
--> statement-breakpoint
ALTER TABLE "totp_backups" ADD CONSTRAINT "totp_backups_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "totp_challenges" ADD CONSTRAINT "totp_challenges_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "totp_factors" ADD CONSTRAINT "totp_factors_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "totp_backup_user" ON "totp_backups" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "totp_user" ON "totp_challenges" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "totp_expiry" ON "totp_challenges" USING btree ("expires");
--> statement-breakpoint
REVOKE ALL ON totp_factors, totp_challenges, totp_backups FROM PUBLIC, app_exec;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON totp_factors, totp_challenges, totp_backups TO app_exec;
