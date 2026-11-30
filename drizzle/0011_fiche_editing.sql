ALTER TABLE "nomination_dossiers" ALTER COLUMN "drive_folder_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "nomination_dossiers" ADD COLUMN "edited_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "nomination_dossiers" ADD COLUMN "edited_by" uuid;--> statement-breakpoint
ALTER TABLE "nomination_dossiers" ADD CONSTRAINT "nomination_dossiers_edited_by_users_id_fk" FOREIGN KEY ("edited_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;