import { and, asc, desc, eq, gte, sql } from "drizzle-orm";
import {
  getDb,
  ingestionRuns,
  jobs,
  sources,
  type Database,
  type IngestionRunError,
  type IngestionTrigger,
  type JobRow,
  type SourceRow,
} from "@/db";
import {
  canonicalizeUrl,
  computeContentHash,
  computeFingerprint,
} from "./canonicalize";
import { getConnector } from "./connectors";
import {
  DEFAULT_EXTRACTION_BATCH_SIZE,
  extractJobWithGemini,
  extractJobsBatchWithGemini,
} from "./extractor";
import { prefilterListing } from "./prefilter";
import { computeFreshnessScore, computeRankScore } from "./ranker";
import type {
  AiMentionSource,
  ConnectorType,
  EmploymentType,
  ExperienceLevel,
  ExtractedJobData,
  RawJobListing,
  RoleCategory,
  SalaryPeriod,
  SourceConnector,
  SourceRecord,
  WorkMode,
} from "./types";

export const DEFAULT_GEMINI_CONCURRENCY = 4;
export const DEFAULT_MAX_JOB_AGE_DAYS = 30;
export const DEDUPE_WINDOW_DAYS = 45;
export const CIRCUIT_BREAKER_THRESHOLD = 10;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface RunnerSourceRecord extends SourceRecord {
  lastFetchedAt: Date | null;
  lastStatus: "ok" | "error" | null;
  lastError: string | null;
  consecutiveFailures: number;
  isActive: boolean;
}

export interface StoredJobRecord {
  id: string;
  canonicalUrl: string;
  fingerprint: string;
  contentHash: string;
  sourceId: string;
  sourcePriority: number;
  title: string;
  companyName: string;
  companyWebsite: string | null;
  companyLogoUrl: string | null;
  locationRaw: string | null;
  workMode: WorkMode;
  regionTags: string[];
  employmentType: EmploymentType;
  roleCategory: RoleCategory;
  aiTools: string[];
  aiMentionSource: AiMentionSource;
  experienceLevel: ExperienceLevel;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  salaryPeriod: SalaryPeriod | null;
  requirements: string[];
  summary: string;
  descriptionText: string;
  relevanceScore: number;
  freshnessScore: number;
  rankScore: number;
  postedAt: Date | null;
  firstSeenAt: Date;
  lastSeenAt: Date;
  isActive: boolean;
}

export type NewStoredJobRecord = Omit<StoredJobRecord, "id">;

export interface ActiveJobScoreSnapshot {
  id: string;
  relevanceScore: number;
  freshnessScore: number;
  rankScore: number;
  aiMentionSource: AiMentionSource;
  roleCategory: RoleCategory;
  aiTools: string[];
  salaryMin: number | null;
  salaryMax: number | null;
  postedAt: Date | null;
  firstSeenAt: Date;
}

export interface IngestionRunFinalizeData {
  finishedAt: Date;
  sourcesChecked: number;
  rawFetched: number;
  preFiltered: number;
  llmExtracted: number;
  deduped: number;
  newInserted: number;
  expiredMarked: number;
  errors: IngestionRunError[];
}

export interface IngestionStore {
  listActiveSources(limit?: number): Promise<RunnerSourceRecord[]>;
  recordSourceSuccess(sourceId: string, fetchedAt: Date): Promise<void>;
  updateSourceConfig?(
    sourceId: string,
    config: Record<string, unknown>,
  ): Promise<void>;
  recordSourceFailure(
    sourceId: string,
    errorMessage: string,
    fetchedAt: Date,
  ): Promise<{ consecutiveFailures: number; deactivated: boolean }>;
  createIngestionRun(
    trigger: IngestionTrigger,
    startedAt: Date,
  ): Promise<{ id: string }>;
  finalizeIngestionRun(
    runId: string,
    data: IngestionRunFinalizeData,
  ): Promise<void>;
  findJobByCanonicalUrl(canonicalUrl: string): Promise<StoredJobRecord | null>;
  findRecentJobByFingerprint(
    fingerprint: string,
    since: Date,
  ): Promise<StoredJobRecord | null>;
  insertJob(input: NewStoredJobRecord): Promise<StoredJobRecord>;
  updateJobById(
    id: string,
    patch: Partial<NewStoredJobRecord>,
  ): Promise<void>;
  listActiveJobsForScoring(): Promise<ActiveJobScoreSnapshot[]>;
  updateJobScores(
    updates: Array<{ id: string; freshnessScore: number; rankScore: number }>,
  ): Promise<void>;
}

export interface UpsertExtractedJobParams {
  store?: IngestionStore;
  db?: Database;
  source: Pick<SourceRecord, "id" | "priorityTier">;
  listing: RawJobListing;
  extracted: ExtractedJobData;
  canonicalUrl?: string;
  contentHash?: string;
  now?: Date;
}

export interface RunIngestionPipelineOptions {
  trigger: IngestionTrigger;
  sourceLimit?: number;
  concurrency?: number;
  batchSize?: number;
  minExtractionIntervalMs?: number;
  maxJobAgeDays?: number | null;
  db?: Database;
  store?: IngestionStore;
  extractJob?: (listing: RawJobListing) => Promise<ExtractedJobData>;
  extractJobsBatch?: (listings: RawJobListing[]) => Promise<ExtractedJobData[]>;
  getConnectorFn?: (type: ConnectorType) => SourceConnector;
  now?: Date;
}

const DEFAULT_GEMINI_RPM_LIMIT = 14;

export function resolveGeminiMinIntervalMs(
  options: Pick<
    RunIngestionPipelineOptions,
    "minExtractionIntervalMs" | "extractJob" | "extractJobsBatch"
  >,
): number {
  if (options.minExtractionIntervalMs !== undefined) {
    return Math.max(0, options.minExtractionIntervalMs);
  }
  if (options.extractJob || options.extractJobsBatch) {
    return 0;
  }
  const rawRpm = process.env.GEMINI_RPM_LIMIT;
  const parsedRpm =
    rawRpm !== undefined && rawRpm.trim() !== ""
      ? Number(rawRpm)
      : DEFAULT_GEMINI_RPM_LIMIT;
  if (!Number.isFinite(parsedRpm) || parsedRpm <= 0) {
    return 0;
  }
  return Math.ceil(60_000 / parsedRpm);
}

function createExtractionPacer(minIntervalMs: number): () => Promise<void> {
  if (minIntervalMs <= 0) {
    return async () => {};
  }

  let nextAvailableAt = 0;
  return async () => {
    const nowMs = Date.now();
    const scheduledAt = Math.max(nowMs, nextAvailableAt);
    nextAvailableAt = scheduledAt + minIntervalMs;
    const waitMs = scheduledAt - nowMs;
    if (waitMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  };
}

export interface IngestionSummary {
  runId: string;
  trigger: IngestionTrigger;
  sourcesChecked: number;
  rawFetched: number;
  preFiltered: number;
  llmExtracted: number;
  deduped: number;
  newInserted: number;
  updated: number;
  expiredMarked: number;
  errors: IngestionRunError[];
}

function toRunnerSourceRecord(row: SourceRow): RunnerSourceRecord {
  return {
    id: row.id,
    name: row.name,
    connectorType: row.connectorType,
    priorityTier: row.priorityTier,
    config: row.config,
    isActive: row.isActive,
    lastFetchedAt: row.lastFetchedAt,
    lastStatus: row.lastStatus,
    lastError: row.lastError,
    consecutiveFailures: row.consecutiveFailures,
  };
}

function toStoredJobRecord(row: JobRow): StoredJobRecord {
  return {
    id: row.id,
    canonicalUrl: row.canonicalUrl,
    fingerprint: row.fingerprint,
    contentHash: row.contentHash,
    sourceId: row.sourceId,
    sourcePriority: row.sourcePriority,
    title: row.title,
    companyName: row.companyName,
    companyWebsite: row.companyWebsite,
    companyLogoUrl: row.companyLogoUrl,
    locationRaw: row.locationRaw,
    workMode: row.workMode,
    regionTags: [...row.regionTags],
    employmentType: row.employmentType,
    roleCategory: row.roleCategory,
    aiTools: [...row.aiTools],
    aiMentionSource: row.aiMentionSource,
    experienceLevel: row.experienceLevel,
    salaryMin: row.salaryMin,
    salaryMax: row.salaryMax,
    salaryCurrency: row.salaryCurrency,
    salaryPeriod: row.salaryPeriod,
    requirements: [...row.requirements],
    summary: row.summary,
    descriptionText: row.descriptionText,
    relevanceScore: row.relevanceScore,
    freshnessScore: row.freshnessScore,
    rankScore: row.rankScore,
    postedAt: row.postedAt,
    firstSeenAt: row.firstSeenAt,
    lastSeenAt: row.lastSeenAt,
    isActive: row.isActive,
  };
}

const JOB_SCORE_UPDATE_CONCURRENCY = 10;

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) {
    return [];
  }

  const safeConcurrency = Math.max(1, Math.trunc(concurrency));
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function runWorker(): Promise<void> {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      results[current] = await worker(items[current]);
    }
  }

  const workerCount = Math.min(safeConcurrency, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

export function createDrizzleIngestionStore(
  db: Database = getDb(),
): IngestionStore {
  return {
    async listActiveSources(limit?: number) {
      const baseQuery = db
        .select()
        .from(sources)
        .where(eq(sources.isActive, true))
        .orderBy(
          sql`${sources.lastFetchedAt} ASC NULLS FIRST`,
          asc(sources.priorityTier),
          asc(sources.createdAt),
        );

      const rows =
        limit !== undefined ? await baseQuery.limit(limit) : await baseQuery;
      return rows.map(toRunnerSourceRecord);
    },

    async recordSourceSuccess(sourceId: string, fetchedAt: Date) {
      await db
        .update(sources)
        .set({
          lastFetchedAt: fetchedAt,
          lastStatus: "ok",
          lastError: null,
          consecutiveFailures: 0,
        })
        .where(eq(sources.id, sourceId));
    },

    async updateSourceConfig(sourceId: string, config: Record<string, unknown>) {
      await db
        .update(sources)
        .set({ config })
        .where(eq(sources.id, sourceId));
    },

    async recordSourceFailure(
      sourceId: string,
      errorMessage: string,
      fetchedAt: Date,
    ) {
      const updated = await db
        .update(sources)
        .set({
          lastFetchedAt: fetchedAt,
          lastStatus: "error",
          lastError: errorMessage,
          consecutiveFailures: sql`${sources.consecutiveFailures} + 1`,
          isActive: sql`case when ${sources.consecutiveFailures} + 1 >= ${CIRCUIT_BREAKER_THRESHOLD} then false else ${sources.isActive} end`,
        })
        .where(eq(sources.id, sourceId))
        .returning({
          consecutiveFailures: sources.consecutiveFailures,
          isActive: sources.isActive,
        });

      const row = updated[0];
      return {
        consecutiveFailures: row?.consecutiveFailures ?? 0,
        deactivated: row ? !row.isActive : false,
      };
    },

    async createIngestionRun(trigger: IngestionTrigger, startedAt: Date) {
      const rows = await db
        .insert(ingestionRuns)
        .values({ trigger, startedAt })
        .returning({ id: ingestionRuns.id });
      return { id: rows[0].id };
    },

    async finalizeIngestionRun(runId: string, data: IngestionRunFinalizeData) {
      await db
        .update(ingestionRuns)
        .set({
          finishedAt: data.finishedAt,
          sourcesChecked: data.sourcesChecked,
          rawFetched: data.rawFetched,
          preFiltered: data.preFiltered,
          llmExtracted: data.llmExtracted,
          deduped: data.deduped,
          newInserted: data.newInserted,
          expiredMarked: data.expiredMarked,
          errors: data.errors,
        })
        .where(eq(ingestionRuns.id, runId));
    },

    async findJobByCanonicalUrl(canonicalUrl: string) {
      const rows = await db
        .select()
        .from(jobs)
        .where(eq(jobs.canonicalUrl, canonicalUrl))
        .limit(1);
      return rows[0] ? toStoredJobRecord(rows[0]) : null;
    },

    async findRecentJobByFingerprint(fingerprint: string, since: Date) {
      const rows = await db
        .select()
        .from(jobs)
        .where(
          and(
            eq(jobs.fingerprint, fingerprint),
            eq(jobs.isActive, true),
            gte(jobs.lastSeenAt, since),
          ),
        )
        .orderBy(asc(jobs.sourcePriority), desc(jobs.lastSeenAt))
        .limit(1);
      return rows[0] ? toStoredJobRecord(rows[0]) : null;
    },

    async insertJob(input: NewStoredJobRecord) {
      const rows = await db.insert(jobs).values(input).returning();
      return toStoredJobRecord(rows[0]);
    },

    async updateJobById(id: string, patch: Partial<NewStoredJobRecord>) {
      await db.update(jobs).set(patch).where(eq(jobs.id, id));
    },

    async listActiveJobsForScoring() {
      const rows = await db
        .select({
          id: jobs.id,
          relevanceScore: jobs.relevanceScore,
          freshnessScore: jobs.freshnessScore,
          rankScore: jobs.rankScore,
          aiMentionSource: jobs.aiMentionSource,
          roleCategory: jobs.roleCategory,
          aiTools: jobs.aiTools,
          salaryMin: jobs.salaryMin,
          salaryMax: jobs.salaryMax,
          postedAt: jobs.postedAt,
          firstSeenAt: jobs.firstSeenAt,
        })
        .from(jobs)
        .where(eq(jobs.isActive, true));

      return rows.map((row) => ({
        ...row,
        aiTools: [...row.aiTools],
      }));
    },

    async updateJobScores(updates) {
      if (updates.length === 0) {
        return;
      }

      const SCORE_BATCH_SIZE = 200;
      for (let i = 0; i < updates.length; i += SCORE_BATCH_SIZE) {
        const chunk = updates.slice(i, i + SCORE_BATCH_SIZE);
        const valuesSql = sql.join(
          chunk.map(
            (item) =>
              sql`(${item.id}::uuid, ${item.freshnessScore}::smallint, ${item.rankScore}::real)`,
          ),
          sql`, `,
        );

        await db.execute(sql`
          UPDATE ${jobs} AS j
          SET
            freshness_score = v.freshness_score,
            rank_score = v.rank_score
          FROM (VALUES ${valuesSql}) AS v(id, freshness_score, rank_score)
          WHERE j.id = v.id
        `);
      }
    },
  };
}

function mergeAiToolsUnion(existing: string[], incoming: string[]): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];

  for (const tool of [...existing, ...incoming]) {
    const cleaned = tool.trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(cleaned);
    }
  }

  return merged;
}

function mergeAiMentionSource(
  existing: AiMentionSource,
  incoming: AiMentionSource,
): AiMentionSource {
  if (existing === "title" || incoming === "title") {
    return "title";
  }
  if (existing === "description_only" || incoming === "description_only") {
    return "description_only";
  }
  return "none";
}

function computeJobScores(params: {
  relevanceScore: number;
  aiMentionSource: AiMentionSource;
  roleCategory: RoleCategory;
  aiTools: string[];
  salaryMin: number | null;
  salaryMax: number | null;
  referenceDate: Date;
  now: Date;
}): { freshnessScore: number; rankScore: number } {
  const freshnessScore = computeFreshnessScore(params.referenceDate, params.now);
  const rankScore = computeRankScore({
    relevanceScore: params.relevanceScore,
    freshnessScore,
    aiMentionSource: params.aiMentionSource,
    roleCategory: params.roleCategory,
    aiToolsCount: params.aiTools.length,
    hasSalary: params.salaryMin !== null || params.salaryMax !== null,
  });
  return { freshnessScore, rankScore };
}

interface IncomingJobFields {
  canonicalUrl: string;
  fingerprint: string;
  contentHash: string;
  sourceId: string;
  sourcePriority: number;
  title: string;
  companyName: string;
  companyWebsite: string | null;
  companyLogoUrl: string | null;
  locationRaw: string | null;
  workMode: WorkMode;
  regionTags: string[];
  employmentType: EmploymentType;
  roleCategory: RoleCategory;
  aiTools: string[];
  aiMentionSource: AiMentionSource;
  experienceLevel: ExperienceLevel;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  salaryPeriod: SalaryPeriod | null;
  requirements: string[];
  summary: string;
  descriptionText: string;
  relevanceScore: number;
  postedAt: Date | null;
}

function buildMergedJobPatch(params: {
  existing: StoredJobRecord;
  incoming: IncomingJobFields;
  shouldPromotePrimaryFields: boolean;
  includeCanonicalUrl: boolean;
  now: Date;
}): Partial<NewStoredJobRecord> {
  const { existing, incoming, shouldPromotePrimaryFields, includeCanonicalUrl, now } =
    params;

  const mergedAiTools = mergeAiToolsUnion(existing.aiTools, incoming.aiTools);
  const mergedAiMentionSource = mergeAiMentionSource(
    existing.aiMentionSource,
    incoming.aiMentionSource,
  );

  const pickField = <T>(
    existingVal: T | null,
    incomingVal: T | null,
  ): T | null =>
    shouldPromotePrimaryFields
      ? incomingVal ?? existingVal
      : existingVal ?? incomingVal;

  const salaryMin = pickField(existing.salaryMin, incoming.salaryMin);
  const salaryMax = pickField(existing.salaryMax, incoming.salaryMax);
  const salaryCurrency = pickField(
    existing.salaryCurrency,
    incoming.salaryCurrency,
  );
  const salaryPeriod = pickField(existing.salaryPeriod, incoming.salaryPeriod);
  const companyWebsite = pickField(
    existing.companyWebsite,
    incoming.companyWebsite,
  );
  const companyLogoUrl = pickField(
    existing.companyLogoUrl,
    incoming.companyLogoUrl,
  );
  const postedAt = pickField(existing.postedAt, incoming.postedAt);

  const relevanceScore = shouldPromotePrimaryFields
    ? incoming.relevanceScore
    : Math.max(existing.relevanceScore, incoming.relevanceScore);
  const roleCategory = shouldPromotePrimaryFields
    ? incoming.roleCategory
    : existing.roleCategory;

  const { freshnessScore, rankScore } = computeJobScores({
    relevanceScore,
    aiMentionSource: mergedAiMentionSource,
    roleCategory,
    aiTools: mergedAiTools,
    salaryMin,
    salaryMax,
    referenceDate: postedAt ?? existing.firstSeenAt,
    now,
  });

  const patch: Partial<NewStoredJobRecord> = {
    companyWebsite,
    companyLogoUrl,
    aiTools: mergedAiTools,
    aiMentionSource: mergedAiMentionSource,
    salaryMin,
    salaryMax,
    salaryCurrency,
    salaryPeriod,
    postedAt,
    relevanceScore,
    freshnessScore,
    rankScore,
    lastSeenAt: now,
    isActive: true,
  };

  if (shouldPromotePrimaryFields) {
    if (includeCanonicalUrl) {
      patch.canonicalUrl = incoming.canonicalUrl;
    }
    patch.fingerprint = incoming.fingerprint;
    patch.contentHash = incoming.contentHash;
    patch.sourceId = incoming.sourceId;
    patch.sourcePriority = incoming.sourcePriority;
    patch.title = incoming.title;
    patch.companyName = incoming.companyName;
    patch.locationRaw = incoming.locationRaw ?? existing.locationRaw;
    patch.workMode = incoming.workMode;
    patch.regionTags =
      incoming.regionTags.length > 0
        ? incoming.regionTags
        : existing.regionTags;
    patch.employmentType = incoming.employmentType;
    patch.roleCategory = incoming.roleCategory;
    patch.experienceLevel = incoming.experienceLevel;
    patch.requirements =
      incoming.requirements.length > 0
        ? incoming.requirements
        : existing.requirements;
    patch.summary = incoming.summary;
    patch.descriptionText = incoming.descriptionText;
  }

  return patch;
}

/**
 * Inserts a newly extracted job, updates an existing job matched by canonicalUrl,
 * or deduplicates/promotes an existing job matched by fingerprint within 45 days.
 */
export async function upsertExtractedJob(
  params: UpsertExtractedJobParams,
): Promise<"inserted" | "updated" | "deduped"> {
  const store = params.store ?? createDrizzleIngestionStore(params.db ?? getDb());
  const now = params.now ?? new Date();
  const canonicalUrl =
    params.canonicalUrl ?? canonicalizeUrl(params.listing.applyUrl);
  if (!canonicalUrl) {
    throw new Error(
      `Cannot upsert listing "${params.listing.title}" without a valid canonicalUrl.`,
    );
  }

  const contentHash =
    params.contentHash ??
    computeContentHash(params.listing.title, params.listing.descriptionText);

  const companyName =
    params.extracted.companyName.trim() || params.listing.companyName.trim();
  const fingerprint = computeFingerprint(
    companyName,
    params.listing.title,
    params.extracted.workMode,
  );

  const incoming: IncomingJobFields = {
    canonicalUrl,
    fingerprint,
    contentHash,
    sourceId: params.source.id,
    sourcePriority: params.source.priorityTier,
    title: params.listing.title,
    companyName,
    companyWebsite:
      params.extracted.companyWebsite ?? params.listing.companyWebsite ?? null,
    companyLogoUrl: params.listing.companyLogoUrl ?? null,
    locationRaw:
      params.extracted.locationRaw ?? params.listing.locationRaw ?? null,
    workMode: params.extracted.workMode,
    regionTags: params.extracted.regionTags,
    employmentType: params.extracted.employmentType,
    roleCategory: params.extracted.roleCategory,
    aiTools: mergeAiToolsUnion([], params.extracted.aiTools),
    aiMentionSource: params.extracted.aiMentionSource,
    experienceLevel: params.extracted.experienceLevel,
    salaryMin:
      params.extracted.salaryMin ?? params.listing.salaryMinHint ?? null,
    salaryMax:
      params.extracted.salaryMax ?? params.listing.salaryMaxHint ?? null,
    salaryCurrency:
      params.extracted.salaryCurrency ?? params.listing.salaryCurrencyHint ?? null,
    salaryPeriod:
      params.extracted.salaryPeriod ?? params.listing.salaryPeriodHint ?? null,
    requirements: params.extracted.requirements,
    summary: params.extracted.summary,
    descriptionText: params.listing.descriptionText,
    relevanceScore: params.extracted.relevanceScore,
    postedAt: params.listing.postedAt ?? null,
  };

  const existingByUrl = await store.findJobByCanonicalUrl(canonicalUrl);
  if (existingByUrl) {
    const patch = buildMergedJobPatch({
      existing: existingByUrl,
      incoming,
      shouldPromotePrimaryFields:
        params.source.priorityTier <= existingByUrl.sourcePriority,
      includeCanonicalUrl: false,
      now,
    });
    await store.updateJobById(existingByUrl.id, patch);
    return "updated";
  }

  const dedupeWindowStart = new Date(
    now.getTime() - DEDUPE_WINDOW_DAYS * MS_PER_DAY,
  );
  const existingByFingerprint = await store.findRecentJobByFingerprint(
    fingerprint,
    dedupeWindowStart,
  );

  if (existingByFingerprint) {
    const patch = buildMergedJobPatch({
      existing: existingByFingerprint,
      incoming,
      shouldPromotePrimaryFields:
        params.source.priorityTier < existingByFingerprint.sourcePriority,
      includeCanonicalUrl: true,
      now,
    });
    await store.updateJobById(existingByFingerprint.id, patch);
    return "deduped";
  }

  const { freshnessScore, rankScore } = computeJobScores({
    relevanceScore: incoming.relevanceScore,
    aiMentionSource: incoming.aiMentionSource,
    roleCategory: incoming.roleCategory,
    aiTools: incoming.aiTools,
    salaryMin: incoming.salaryMin,
    salaryMax: incoming.salaryMax,
    referenceDate: incoming.postedAt ?? now,
    now,
  });

  await store.insertJob({
    canonicalUrl: incoming.canonicalUrl,
    fingerprint: incoming.fingerprint,
    contentHash: incoming.contentHash,
    sourceId: incoming.sourceId,
    sourcePriority: incoming.sourcePriority,
    title: incoming.title,
    companyName: incoming.companyName,
    companyWebsite: incoming.companyWebsite,
    companyLogoUrl: incoming.companyLogoUrl,
    locationRaw: incoming.locationRaw,
    workMode: incoming.workMode,
    regionTags: incoming.regionTags,
    employmentType: incoming.employmentType,
    roleCategory: incoming.roleCategory,
    aiTools: incoming.aiTools,
    aiMentionSource: incoming.aiMentionSource,
    experienceLevel: incoming.experienceLevel,
    salaryMin: incoming.salaryMin,
    salaryMax: incoming.salaryMax,
    salaryCurrency: incoming.salaryCurrency,
    salaryPeriod: incoming.salaryPeriod,
    requirements: incoming.requirements,
    summary: incoming.summary,
    descriptionText: incoming.descriptionText,
    relevanceScore: incoming.relevanceScore,
    freshnessScore,
    rankScore,
    postedAt: incoming.postedAt,
    firstSeenAt: now,
    lastSeenAt: now,
    isActive: true,
  });

  return "inserted";
}

async function refreshActiveJobScores(
  store: IngestionStore,
  now: Date,
  maxAgeMs: number | null,
): Promise<number> {
  const activeJobs = await store.listActiveJobsForScoring();
  const updates: Array<{
    id: string;
    freshnessScore: number;
    rankScore: number;
  }> = [];
  let expiredCount = 0;

  for (const job of activeJobs) {
    const referenceDate = job.postedAt ?? job.firstSeenAt;
    if (maxAgeMs !== null && now.getTime() - referenceDate.getTime() > maxAgeMs) {
      await store.updateJobById(job.id, { isActive: false });
      expiredCount += 1;
      continue;
    }

    const { freshnessScore, rankScore } = computeJobScores({
      relevanceScore: job.relevanceScore,
      aiMentionSource: job.aiMentionSource,
      roleCategory: job.roleCategory,
      aiTools: job.aiTools,
      salaryMin: job.salaryMin,
      salaryMax: job.salaryMax,
      referenceDate,
      now,
    });

    if (
      freshnessScore !== job.freshnessScore ||
      rankScore !== job.rankScore
    ) {
      updates.push({ id: job.id, freshnessScore, rankScore });
    }
  }

  if (updates.length > 0) {
    await store.updateJobScores(updates);
  }

  return expiredCount;
}

interface CandidateForExtraction {
  listing: RawJobListing;
  canonicalUrl: string;
  contentHash: string;
  existingByUrl: StoredJobRecord | null;
}

const MS_PER_HOUR = 60 * 60 * 1000;

function getUtcMonthKey(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function getMissingApiKeyEnv(connectorType: ConnectorType): string | null {
  if (connectorType === "serpapi" && !process.env.SERPAPI_API_KEY?.trim()) {
    return "SERPAPI_API_KEY";
  }
  if (connectorType === "jsearch" && !process.env.RAPIDAPI_KEY?.trim()) {
    return "RAPIDAPI_KEY";
  }
  return null;
}

function isSourceOnCooldown(source: RunnerSourceRecord, now: Date): boolean {
  const intervalHours = source.config.minFetchIntervalHours;
  if (
    typeof intervalHours !== "number" ||
    !Number.isFinite(intervalHours) ||
    intervalHours <= 0 ||
    !source.lastFetchedAt
  ) {
    return false;
  }
  return now.getTime() - source.lastFetchedAt.getTime() < intervalHours * MS_PER_HOUR;
}

function getMonthlyQuotaUsed(
  config: Record<string, unknown>,
  monthKey: string,
): number {
  if (
    config.quotaMonth === monthKey &&
    typeof config.quotaUsed === "number" &&
    Number.isFinite(config.quotaUsed) &&
    config.quotaUsed >= 0
  ) {
    return config.quotaUsed;
  }
  return 0;
}

function isDailyQuotaError(message: string): boolean {
  return /GenerateRequestsPerDay|requests?\s+per\s+day\s+limit/i.test(message);
}

async function checkAndReserveMonthlyQuota(
  source: RunnerSourceRecord,
  allSources: RunnerSourceRecord[],
  store: IngestionStore,
  now: Date,
): Promise<boolean> {
  const monthlyLimit =
    typeof source.config.monthlyQuotaLimit === "number" &&
    Number.isFinite(source.config.monthlyQuotaLimit) &&
    source.config.monthlyQuotaLimit >= 0
      ? source.config.monthlyQuotaLimit
      : null;

  const quotaGroup =
    typeof source.config.quotaGroup === "string" &&
    source.config.quotaGroup.trim().length > 0
      ? source.config.quotaGroup.trim()
      : null;

  const groupLimit =
    quotaGroup &&
    typeof source.config.quotaGroupLimit === "number" &&
    Number.isFinite(source.config.quotaGroupLimit) &&
    source.config.quotaGroupLimit >= 0
      ? source.config.quotaGroupLimit
      : null;

  if (monthlyLimit === null && groupLimit === null) {
    return true;
  }

  const monthKey = getUtcMonthKey(now);
  const sourceUsed = getMonthlyQuotaUsed(source.config, monthKey);
  if (monthlyLimit !== null && sourceUsed >= monthlyLimit) {
    return false;
  }

  if (quotaGroup && groupLimit !== null) {
    const groupUsed = allSources.reduce((sum, s) => {
      if (s.config.quotaGroup === quotaGroup) {
        return sum + getMonthlyQuotaUsed(s.config, monthKey);
      }
      return sum;
    }, 0);
    if (groupUsed >= groupLimit) {
      return false;
    }
  }

  const nextConfig: Record<string, unknown> = {
    ...source.config,
    quotaMonth: monthKey,
    quotaUsed: sourceUsed + 1,
  };
  source.config = nextConfig;
  await store.updateSourceConfig?.(source.id, nextConfig);
  return true;
}

/**
 * Executes the full ingestion pipeline across active sources with hash short-circuiting,
 * Stage 1 pre-filtering, quota/cooldown guards, batched Gemini extraction, strict
 * remote video filtering for newly ingested jobs, cross-source deduplication,
 * circuit-breaking on failing sources, score refreshes, and audit logging in `ingestion_runs`.
 */
export async function runIngestionPipeline(
  options: RunIngestionPipelineOptions,
): Promise<IngestionSummary> {
  const now = options.now ?? new Date();
  const maxAgeDays =
    options.maxJobAgeDays === undefined
      ? DEFAULT_MAX_JOB_AGE_DAYS
      : options.maxJobAgeDays;
  const maxAgeMs =
    typeof maxAgeDays === "number" && Number.isFinite(maxAgeDays) && maxAgeDays > 0
      ? maxAgeDays * MS_PER_DAY
      : null;
  const concurrency = options.concurrency ?? DEFAULT_GEMINI_CONCURRENCY;
  const batchSize = Math.max(
    1,
    Math.trunc(options.batchSize ?? DEFAULT_EXTRACTION_BATCH_SIZE),
  );
  const paceExtraction = createExtractionPacer(
    resolveGeminiMinIntervalMs(options),
  );
  const store =
    options.store ?? createDrizzleIngestionStore(options.db ?? getDb());
  const useSingleJobExtractor = Boolean(
    options.extractJob && !options.extractJobsBatch,
  );
  const extractJob = options.extractJob ?? extractJobWithGemini;
  const extractJobsBatch =
    options.extractJobsBatch ?? extractJobsBatchWithGemini;
  const getConnectorFn = options.getConnectorFn ?? getConnector;

  const run = await store.createIngestionRun(options.trigger, now);

  let sourcesChecked = 0;
  let rawFetched = 0;
  let preFiltered = 0;
  let llmExtracted = 0;
  let deduped = 0;
  let newInserted = 0;
  let updated = 0;
  let expiredMarked = 0;
  let dailyQuotaExhausted = false;
  const errors: IngestionRunError[] = [];

  try {
    const activeSources = await store.listActiveSources(options.sourceLimit);

    for (const source of activeSources) {
      if (getMissingApiKeyEnv(source.connectorType)) {
        continue;
      }
      if (isSourceOnCooldown(source, now)) {
        continue;
      }

      const quotaAllowed = await checkAndReserveMonthlyQuota(
        source,
        activeSources,
        store,
        now,
      );
      if (!quotaAllowed) {
        continue;
      }

      sourcesChecked += 1;

      try {
        const connector = getConnectorFn(source.connectorType);
        const listings = await connector.fetchListings(source);
        rawFetched += listings.length;

        const candidates: CandidateForExtraction[] = [];
        const seenCanonicalUrls = new Set<string>();

        for (const listing of listings) {
          const canonicalUrl = canonicalizeUrl(listing.applyUrl);
          if (!canonicalUrl || seenCanonicalUrls.has(canonicalUrl)) {
            continue;
          }
          seenCanonicalUrls.add(canonicalUrl);

          const contentHash = computeContentHash(
            listing.title,
            listing.descriptionText,
          );

          let existingByUrl: StoredJobRecord | null;
          try {
            existingByUrl = await store.findJobByCanonicalUrl(canonicalUrl);

            const ageReference = listing.postedAt ?? existingByUrl?.postedAt ?? null;
            if (
              maxAgeMs !== null &&
              ageReference !== null &&
              now.getTime() - ageReference.getTime() > maxAgeMs
            ) {
              if (existingByUrl?.isActive) {
                await store.updateJobById(existingByUrl.id, {
                  isActive: false,
                  lastSeenAt: now,
                });
                expiredMarked += 1;
              }
              continue;
            }

            if (existingByUrl && existingByUrl.contentHash === contentHash) {
              const { freshnessScore, rankScore } = computeJobScores({
                relevanceScore: existingByUrl.relevanceScore,
                aiMentionSource: existingByUrl.aiMentionSource,
                roleCategory: existingByUrl.roleCategory,
                aiTools: existingByUrl.aiTools,
                salaryMin: existingByUrl.salaryMin,
                salaryMax: existingByUrl.salaryMax,
                referenceDate:
                  existingByUrl.postedAt ?? existingByUrl.firstSeenAt,
                now,
              });

              await store.updateJobById(existingByUrl.id, {
                lastSeenAt: now,
                isActive: true,
                freshnessScore,
                rankScore,
              });
              deduped += 1;
              continue;
            }
          } catch (error) {
            const message =
              error instanceof Error ? error.message : String(error);
            errors.push({ sourceId: source.id, message });
            continue;
          }

          const prefilterResult = prefilterListing({
            title: listing.title,
            descriptionText: listing.descriptionText,
          });
          if (!prefilterResult.keep) {
            continue;
          }

          preFiltered += 1;
          candidates.push({
            listing,
            canonicalUrl,
            contentHash,
            existingByUrl,
          });
        }

        let extractionOutcomes: Array<{
          candidate: CandidateForExtraction;
          extracted: ExtractedJobData | null;
          error: string | null;
        }> = [];

        if (dailyQuotaExhausted) {
          extractionOutcomes = [];
        } else if (useSingleJobExtractor) {
          extractionOutcomes = await mapWithConcurrency(
            candidates,
            concurrency,
            async (candidate) => {
              try {
                await paceExtraction();
                const extracted = await extractJob(candidate.listing);
                return { candidate, extracted, error: null as string | null };
              } catch (error) {
                const message =
                  error instanceof Error ? error.message : String(error);
                if (isDailyQuotaError(message)) {
                  dailyQuotaExhausted = true;
                }
                return { candidate, extracted: null, error: message };
              }
            },
          );
        } else {
          for (let i = 0; i < candidates.length; i += batchSize) {
            if (dailyQuotaExhausted) {
              break;
            }
            const chunk = candidates.slice(i, i + batchSize);
            try {
              await paceExtraction();
              const batchResults = await extractJobsBatch(
                chunk.map((item) => item.listing),
              );
              for (let j = 0; j < chunk.length; j += 1) {
                extractionOutcomes.push({
                  candidate: chunk[j],
                  extracted: batchResults[j] ?? null,
                  error: batchResults[j] ? null : "Missing batch extraction result",
                });
              }
            } catch (error) {
              const message =
                error instanceof Error ? error.message : String(error);
              if (isDailyQuotaError(message)) {
                dailyQuotaExhausted = true;
              }
              errors.push({ sourceId: source.id, message });
            }
          }
        }

        for (const item of extractionOutcomes) {
          if (item.error || !item.extracted) {
            errors.push({
              sourceId: source.id,
              message: item.error ?? "Unknown extraction failure",
            });
            continue;
          }

          llmExtracted += 1;

          if (!item.extracted.isRelevantCreativeRole) {
            if (item.candidate.existingByUrl?.isActive) {
              try {
                await store.updateJobById(item.candidate.existingByUrl.id, {
                  isActive: false,
                  lastSeenAt: now,
                });
                expiredMarked += 1;
              } catch (error) {
                const message =
                  error instanceof Error ? error.message : String(error);
                errors.push({ sourceId: source.id, message });
              }
            }
            continue;
          }

          const isStrictRemoteVideo =
            (item.extracted.roleCategory === "ai_video_editor" ||
              item.extracted.roleCategory === "video_editor") &&
            item.extracted.workMode === "remote";

          if (!isStrictRemoteVideo) {
            continue;
          }

          try {
            const outcome = await upsertExtractedJob({
              store,
              source,
              listing: item.candidate.listing,
              extracted: item.extracted,
              canonicalUrl: item.candidate.canonicalUrl,
              contentHash: item.candidate.contentHash,
              now,
            });

            if (outcome === "inserted") {
              newInserted += 1;
            } else if (outcome === "deduped") {
              deduped += 1;
            } else {
              updated += 1;
            }
          } catch (error) {
            const message =
              error instanceof Error ? error.message : String(error);
            errors.push({ sourceId: source.id, message });
          }
        }

        await store.recordSourceSuccess(source.id, now);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        errors.push({ sourceId: source.id, message });
        await store.recordSourceFailure(source.id, message, now);
      }
    }

    expiredMarked += await refreshActiveJobScores(store, now, maxAgeMs);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    errors.push({ sourceId: "pipeline", message });
    throw error;
  } finally {
    await store.finalizeIngestionRun(run.id, {
      finishedAt: options.now ?? new Date(),
      sourcesChecked,
      rawFetched,
      preFiltered,
      llmExtracted,
      deduped,
      newInserted,
      expiredMarked,
      errors,
    });
  }

  return {
    runId: run.id,
    trigger: options.trigger,
    sourcesChecked,
    rawFetched,
    preFiltered,
    llmExtracted,
    deduped,
    newInserted,
    updated,
    expiredMarked,
    errors,
  };
}
