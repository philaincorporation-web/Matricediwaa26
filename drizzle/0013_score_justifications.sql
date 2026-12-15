CREATE TABLE "score_justifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"juror_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"body" text NOT NULL,
	"scores" jsonb NOT NULL,
	"nomination_count" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"review_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "score_justifications_status" CHECK ("score_justifications"."status" in ('pending','approved','rejected')),
	CONSTRAINT "score_justifications_length" CHECK (char_length("score_justifications"."body") between 1 and 2000)
);
--> statement-breakpoint
ALTER TABLE "score_justifications" ADD CONSTRAINT "score_justifications_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "score_justifications" ADD CONSTRAINT "score_justifications_juror_id_users_id_fk" FOREIGN KEY ("juror_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "score_justifications" ADD CONSTRAINT "score_justifications_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "score_justifications" ADD CONSTRAINT "score_justifications_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "score_justifications_pending_unique" ON "score_justifications" USING btree ("juror_id","category_id") WHERE "score_justifications"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "score_justifications_status_idx" ON "score_justifications" USING btree ("status");