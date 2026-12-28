import { desc, sql, type SQL } from "drizzle-orm";
import {
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export type ConnectorType =
  | "greenhouse"
  | "lever"
  | "ashby"
  | "remoteok"
  | "weworkremotely"
  | "remotive"
  | "jobicy"
  | "himalayas"
  | "rss"
  | "html_board"
  | "serpapi"
  | "jsearch";

export type WorkMode = "remote" | "hybrid" | "onsite" | "unknown";

export type EmploymentType =
  | "full_time"
  | "part_time"
  | "contract"
  | "freelance"
  | "unknown";

export type RoleCategory =
  | "ai_video_editor"
  | "video_editor"
  | "social_media_manager"
  | "photographer"
  | "content_creator"
  | "other_creative";

export type AiMentionSource = "title" | "description_only" | "none";

export type ExperienceLevel = "entry" | "mid" | "senior" | "lead" | "unknown";

export type SalaryPeriod = "year" | "month" | "hour" | "project";

export type IngestionTrigger = "github_actions" | "cli" | "cron_api";

export interface IngestionRunError {
  sourceId: string;
  message: string;
}

const tsvector = customType<{ data: string }>({
  dataType() {
    return "tsvector";
  },
});

export const sources = pgTable("sources", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  connectorType: text("connector_type").$type<ConnectorType>().notNull(),
  priorityTier: smallint("priority_tier").notNull(),
  config: jsonb("config").$type<Record<string, unknown>>().notNull(),
  isActive: boolean("is_active").notNull().default(true),
  lastFetchedAt: timestamp("last_fetched_at", { withTimezone: true }),
  lastStatus: text("last_status").$type<"ok" | "error">(),
  lastError: text("last_error"),
  consecutiveFailures: integer("consecutive_failures").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const jobs = pgTable(
  "jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    canonicalUrl: text("canonical_url").notNull(),
    fingerprint: text("fingerprint").notNull(),
    contentHash: text("content_hash").notNull(),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => sources.id),
    sourcePriority: smallint("source_priority").notNull(),
    title: text("title").notNull(),
    companyName: text("company_name").notNull(),
    companyWebsite: text("company_website"),
    companyLogoUrl: text("company_logo_url"),
    locationRaw: text("location_raw"),
    workMode: text("work_mode").$type<WorkMode>().notNull(),
    regionTags: text("region_tags")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    employmentType: text("employment_type").$type<EmploymentType>().notNull(),
    roleCategory: text("role_category").$type<RoleCategory>().notNull(),
    aiTools: text("ai_tools")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    aiMentionSource: text("ai_mention_source").$type<AiMentionSource>().notNull(),
    experienceLevel: text("experience_level").$type<ExperienceLevel>().notNull(),
    salaryMin: integer("salary_min"),
    salaryMax: integer("salary_max"),
    salaryCurrency: text("salary_currency"),
    salaryPeriod: text("salary_period").$type<SalaryPeriod>(),
    requirements: text("requirements")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    summary: text("summary").notNull(),
    descriptionText: text("description_text").notNull(),
    relevanceScore: smallint("relevance_score").notNull(),
    freshnessScore: smallint("freshness_score").notNull(),
    rankScore: real("rank_score").notNull(),
    postedAt: timestamp("posted_at", { withTimezone: true }),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    lastVerifiedAt: timestamp("last_verified_at", { withTimezone: true }),
    isActive: boolean("is_active").notNull().default(true),
    searchVector: tsvector("search_vector").generatedAlwaysAs(
      (): SQL =>
        sql.raw(
          `setweight(to_tsvector('english', coalesce("title", '')), 'A') || setweight(to_tsvector('english', coalesce(immutable_array_to_string("ai_tools", ' '), '') || ' ' || coalesce("company_name", '')), 'B') || setweight(to_tsvector('english', coalesce("summary", '') || ' ' || coalesce("description_text", '')), 'C')`,
        ),
    ),
  },
  (table) => [
    uniqueIndex("jobs_canonical_url_uidx").on(table.canonicalUrl),
    index("jobs_fingerprint_active_idx").on(table.fingerprint, table.isActive),
    index("jobs_active_rank_posted_idx")
      .on(table.isActive, desc(table.rankScore), desc(table.postedAt))
      .where(sql.raw(`"is_active" = true`)),
    index("jobs_active_facets_idx")
      .on(table.roleCategory, table.workMode, table.employmentType)
      .where(sql.raw(`"is_active" = true`)),
    index("jobs_ai_tools_gin_idx").using("gin", table.aiTools),
    index("jobs_search_vector_gin_idx").using("gin", table.searchVector),
  ],
);

export const ingestionRuns = pgTable("ingestion_runs", {
  id: uuid("id").defaultRandom().primaryKey(),
  trigger: text("trigger").$type<IngestionTrigger>().notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  sourcesChecked: integer("sources_checked").notNull().default(0),
  rawFetched: integer("raw_fetched").notNull().default(0),
  preFiltered: integer("pre_filtered").notNull().default(0),
  llmExtracted: integer("llm_extracted").notNull().default(0),
  deduped: integer("deduped").notNull().default(0),
  newInserted: integer("new_inserted").notNull().default(0),
  expiredMarked: integer("expired_marked").notNull().default(0),
  errors: jsonb("errors")
    .$type<IngestionRunError[]>()
    .notNull()
    .default(sql`'[]'::jsonb`),
});

export type SourceRow = typeof sources.$inferSelect;
export type NewSourceRow = typeof sources.$inferInsert;
export type JobRow = typeof jobs.$inferSelect;
export type NewJobRow = typeof jobs.$inferInsert;
export type IngestionRunRow = typeof ingestionRuns.$inferSelect;
export type NewIngestionRunRow = typeof ingestionRuns.$inferInsert;
