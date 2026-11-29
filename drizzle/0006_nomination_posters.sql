CREATE TABLE "nomination_posters" (
	"nomination_id" uuid PRIMARY KEY NOT NULL,
	"thumb" "bytea" NOT NULL,
	"poster" "bytea" NOT NULL,
	"source_hash" text NOT NULL,
	"source_url" text NOT NULL,
	"source_code" text NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "nomination_posters_thumb_size" CHECK (octet_length("nomination_posters"."thumb") <= 100000),
	CONSTRAINT "nomination_posters_poster_size" CHECK (octet_length("nomination_posters"."poster") <= 1500000)
);
--> statement-breakpoint
ALTER TABLE "nomination_posters" ADD CONSTRAINT "nomination_posters_nomination_id_nominations_id_fk" FOREIGN KEY ("nomination_id") REFERENCES "public"."nominations"("id") ON DELETE cascade ON UPDATE no action;