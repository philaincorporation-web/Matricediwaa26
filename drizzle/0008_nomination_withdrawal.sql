ALTER TABLE "nominations" ADD COLUMN "withdrawn_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "nominations" ADD COLUMN "withdrawn_reason" text;--> statement-breakpoint
ALTER TABLE "nominations" ADD COLUMN "withdrawn_by" uuid;--> statement-breakpoint
ALTER TABLE "nominations" ADD CONSTRAINT "nominations_withdrawn_by_users_id_fk" FOREIGN KEY ("withdrawn_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;