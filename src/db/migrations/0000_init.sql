CREATE OR REPLACE FUNCTION immutable_array_to_string(arr text[], sep text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $$
  SELECT COALESCE(array_to_string(COALESCE(arr, '{}'::text[]), sep), '');
$$;
--> statement-breakpoint
CREATE TABLE "ingestion_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trigger" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"sources_checked" integer DEFAULT 0 NOT NULL,
	"raw_fetched" integer DEFAULT 0 NOT NULL,
	"pre_filtered" integer DEFAULT 0 NOT NULL,
	"llm_extracted" integer DEFAULT 0 NOT NULL,
	"deduped" integer DEFAULT 0 NOT NULL,
	"new_inserted" integer DEFAULT 0 NOT NULL,
	"expired_marked" integer DEFAULT 0 NOT NULL,
	"errors" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"canonical_url" text NOT NULL,
	"fingerprint" text NOT NULL,
	"content_hash" text NOT NULL,
	"source_id" uuid NOT NULL,
	"source_priority" smallint NOT NULL,
	"title" text NOT NULL,
	"company_name" text NOT NULL,
	"company_website" text,
	"company_logo_url" text,
	"location_raw" text,
	"work_mode" text NOT NULL,
	"region_tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"employment_type" text NOT NULL,
	"role_category" text NOT NULL,
	"ai_tools" text[] DEFAULT '{}'::text[] NOT NULL,
	"ai_mention_source" text NOT NULL,
	"experience_level" text NOT NULL,
	"salary_min" integer,
	"salary_max" integer,
	"salary_currency" text,
	"salary_period" text,
	"requirements" text[] DEFAULT '{}'::text[] NOT NULL,
	"summary" text NOT NULL,
	"description_text" text NOT NULL,
	"relevance_score" smallint NOT NULL,
	"freshness_score" smallint NOT NULL,
	"rank_score" real NOT NULL,
	"posted_at" timestamp with time zone,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_verified_at" timestamp with time zone,
	"is_active" boolean DEFAULT true NOT NULL,
	"search_vector" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('english', coalesce("title", '')), 'A') || setweight(to_tsvector('english', coalesce(immutable_array_to_string("ai_tools", ' '), '') || ' ' || coalesce("company_name", '')), 'B') || setweight(to_tsvector('english', coalesce("summary", '') || ' ' || coalesce("description_text", '')), 'C')) STORED
);
--> statement-breakpoint
CREATE TABLE "sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"connector_type" text NOT NULL,
	"priority_tier" smallint NOT NULL,
	"config" jsonb NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_fetched_at" timestamp with time zone,
	"last_status" text,
	"last_error" text,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_canonical_url_uidx" ON "jobs" USING btree ("canonical_url");--> statement-breakpoint
CREATE INDEX "jobs_fingerprint_active_idx" ON "jobs" USING btree ("fingerprint","is_active");--> statement-breakpoint
CREATE INDEX "jobs_active_rank_posted_idx" ON "jobs" USING btree ("is_active","rank_score" desc,"posted_at" desc) WHERE "is_active" = true;--> statement-breakpoint
CREATE INDEX "jobs_active_facets_idx" ON "jobs" USING btree ("role_category","work_mode","employment_type") WHERE "is_active" = true;--> statement-breakpoint
CREATE INDEX "jobs_ai_tools_gin_idx" ON "jobs" USING gin ("ai_tools");--> statement-breakpoint
CREATE INDEX "jobs_search_vector_gin_idx" ON "jobs" USING gin ("search_vector");