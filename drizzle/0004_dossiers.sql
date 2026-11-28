CREATE TYPE "public"."document_kind" AS ENUM('cv', 'photo', 'portfolio', 'other');--> statement-breakpoint
CREATE TABLE "dossier_views" (
	"user_id" uuid NOT NULL,
	"nomination_id" uuid NOT NULL,
	"target" text NOT NULL,
	"first_viewed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_viewed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"count" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "dossier_views_user_id_nomination_id_target_pk" PRIMARY KEY("user_id","nomination_id","target")
);
--> statement-breakpoint
CREATE TABLE "nomination_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nomination_id" uuid NOT NULL,
	"kind" "document_kind" NOT NULL,
	"name" text NOT NULL,
	"drive_file_id" text NOT NULL,
	"position" smallint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "nomination_dossiers" (
	"nomination_id" uuid PRIMARY KEY NOT NULL,
	"drive_folder_id" text NOT NULL,
	"fiche_doc_id" text,
	"country" text,
	"structure" text,
	"domain" text,
	"fiche_status" text,
	"presentation" text,
	"fields" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sources" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "family" text;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "family_order" smallint;--> statement-breakpoint
ALTER TABLE "dossier_views" ADD CONSTRAINT "dossier_views_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dossier_views" ADD CONSTRAINT "dossier_views_nomination_id_nominations_id_fk" FOREIGN KEY ("nomination_id") REFERENCES "public"."nominations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nomination_documents" ADD CONSTRAINT "nomination_documents_nomination_id_nominations_id_fk" FOREIGN KEY ("nomination_id") REFERENCES "public"."nominations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nomination_dossiers" ADD CONSTRAINT "nomination_dossiers_nomination_id_nominations_id_fk" FOREIGN KEY ("nomination_id") REFERENCES "public"."nominations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dossier_views_nomination_idx" ON "dossier_views" USING btree ("nomination_id");--> statement-breakpoint
CREATE UNIQUE INDEX "nomination_documents_unique" ON "nomination_documents" USING btree ("nomination_id","drive_file_id");