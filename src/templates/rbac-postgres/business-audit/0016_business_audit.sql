ALTER TABLE "audit_log_system" ADD COLUMN "resource_id" text;--> statement-breakpoint
ALTER TABLE "audit_log_system" ADD CONSTRAINT "audit_system_resource" CHECK ((event NOT LIKE 'business.%' AND resource_id IS NULL));
