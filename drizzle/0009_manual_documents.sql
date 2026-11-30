CREATE TABLE "nomination_document_files" (
	"document_id" uuid PRIMARY KEY NOT NULL,
	"mime" text NOT NULL,
	"data" "bytea" NOT NULL,
	CONSTRAINT "nomination_document_files_mime" CHECK ("nomination_document_files"."mime" in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
	CONSTRAINT "nomination_document_files_size" CHECK (octet_length("nomination_document_files"."data") <= 4000000)
);
--> statement-breakpoint
ALTER TABLE "nomination_documents" ALTER COLUMN "drive_file_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "nomination_documents" ADD COLUMN "source" text DEFAULT 'drive' NOT NULL;--> statement-breakpoint
ALTER TABLE "nomination_documents" ADD COLUMN "url" text;--> statement-breakpoint
ALTER TABLE "nomination_documents" ADD COLUMN "added_by" uuid;--> statement-breakpoint
ALTER TABLE "nomination_documents" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "nomination_document_files" ADD CONSTRAINT "nomination_document_files_document_id_nomination_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."nomination_documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nomination_documents" ADD CONSTRAINT "nomination_documents_added_by_users_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nomination_documents" ADD CONSTRAINT "nomination_documents_source" CHECK (("nomination_documents"."source" = 'drive' and "nomination_documents"."drive_file_id" is not null) or ("nomination_documents"."source" = 'link' and "nomination_documents"."url" like 'https://%') or "nomination_documents"."source" = 'upload');