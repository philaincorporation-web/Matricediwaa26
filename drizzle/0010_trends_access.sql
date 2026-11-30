ALTER TABLE "users" ADD COLUMN "trends_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "trends_export_enabled" boolean DEFAULT true NOT NULL;