CREATE TABLE "nomination_comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nomination_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"parent_id" uuid,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "nomination_comments_length" CHECK (char_length("nomination_comments"."body") between 1 and 2000)
);
--> statement-breakpoint
ALTER TABLE "nomination_comments" ADD CONSTRAINT "nomination_comments_nomination_id_nominations_id_fk" FOREIGN KEY ("nomination_id") REFERENCES "public"."nominations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nomination_comments" ADD CONSTRAINT "nomination_comments_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nomination_comments" ADD CONSTRAINT "nomination_comments_parent_id_nomination_comments_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."nomination_comments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "nomination_comments_nomination_idx" ON "nomination_comments" USING btree ("nomination_id","created_at");