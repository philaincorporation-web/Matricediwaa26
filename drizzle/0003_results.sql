CREATE TABLE "campaign_results" (
	"campaign_id" uuid NOT NULL,
	"nomination_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"rank" smallint,
	"average" numeric(9, 4),
	"submitted_count" smallint NOT NULL,
	"expected_count" smallint NOT NULL,
	"quorum_met" boolean NOT NULL,
	"tied" boolean NOT NULL,
	CONSTRAINT "campaign_results_campaign_id_nomination_id_pk" PRIMARY KEY("campaign_id","nomination_id"),
	CONSTRAINT "campaign_results_average_range" CHECK ("campaign_results"."average" is null or "campaign_results"."average" between 20 and 100)
);
--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "quorum" smallint;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "results_fingerprint" text;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "results_validated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "results_validated_by" uuid;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "results_published_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "campaign_results" ADD CONSTRAINT "campaign_results_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_results" ADD CONSTRAINT "campaign_results_nomination_id_nominations_id_fk" FOREIGN KEY ("nomination_id") REFERENCES "public"."nominations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_results" ADD CONSTRAINT "campaign_results_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "campaign_results_category_idx" ON "campaign_results" USING btree ("category_id");