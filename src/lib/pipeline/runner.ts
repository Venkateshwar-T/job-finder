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
import { extractJobWithGemini } from "./extractor";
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
  db?: Database;
  store?: IngestionStore;
  extractJob?: (listing: RawJobListing) => Promise<ExtractedJobData>;
  getConnectorFn?: (type: ConnectorType) => SourceConnector;
  now?: Date;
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
            gte(jobs.lastSeenAt, since),
          ),
        )
        .orderBy(
          desc(jobs.isActive),
          asc(jobs.sourcePriority),
          desc(jobs.lastSeenAt),
        )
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
      await mapWithConcurrency(
        updates,
        JOB_SCORE_UPDATE_CONCURRENCY,
        async (item) => {
          await db
            .update(jobs)
            .set({
              freshnessScore: item.freshnessScore,
              rankScore: item.rankScore,
            })
            .where(eq(jobs.id, item.id));
        },
      );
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

  const incomingAiTools = mergeAiToolsUnion([], params.extracted.aiTools);
  const incomingSalaryMin =
    params.extracted.salaryMin ?? params.listing.salaryMinHint ?? null;
  const incomingSalaryMax =
    params.extracted.salaryMax ?? params.listing.salaryMaxHint ?? null;
  const incomingSalaryCurrency =
    params.extracted.salaryCurrency ?? params.listing.salaryCurrencyHint ?? null;
  const incomingSalaryPeriod =
    params.extracted.salaryPeriod ?? params.listing.salaryPeriodHint ?? null;
  const incomingCompanyWebsite =
    params.extracted.companyWebsite ?? params.listing.companyWebsite ?? null;
  const incomingCompanyLogoUrl = params.listing.companyLogoUrl ?? null;
  const incomingLocationRaw =
    params.extracted.locationRaw ?? params.listing.locationRaw ?? null;
  const incomingPostedAt = params.listing.postedAt ?? null;

  const existingByUrl = await store.findJobByCanonicalUrl(canonicalUrl);
  if (existingByUrl) {
    const mergedAiTools = mergeAiToolsUnion(
      existingByUrl.aiTools,
      incomingAiTools,
    );
    const mergedAiMentionSource = mergeAiMentionSource(
      existingByUrl.aiMentionSource,
      params.extracted.aiMentionSource,
    );
    const salaryMin = incomingSalaryMin ?? existingByUrl.salaryMin;
    const salaryMax = incomingSalaryMax ?? existingByUrl.salaryMax;
    const salaryCurrency = incomingSalaryCurrency ?? existingByUrl.salaryCurrency;
    const salaryPeriod = incomingSalaryPeriod ?? existingByUrl.salaryPeriod;
    const postedAt = incomingPostedAt ?? existingByUrl.postedAt;
    const shouldUpdateSource =
      params.source.priorityTier <= existingByUrl.sourcePriority;

    const { freshnessScore, rankScore } = computeJobScores({
      relevanceScore: params.extracted.relevanceScore,
      aiMentionSource: mergedAiMentionSource,
      roleCategory: params.extracted.roleCategory,
      aiTools: mergedAiTools,
      salaryMin,
      salaryMax,
      referenceDate: postedAt ?? existingByUrl.firstSeenAt,
      now,
    });

    await store.updateJobById(existingByUrl.id, {
      fingerprint,
      contentHash,
      sourceId: shouldUpdateSource ? params.source.id : existingByUrl.sourceId,
      sourcePriority: shouldUpdateSource
        ? params.source.priorityTier
        : existingByUrl.sourcePriority,
      title: params.listing.title,
      companyName,
      companyWebsite: incomingCompanyWebsite ?? existingByUrl.companyWebsite,
      companyLogoUrl: incomingCompanyLogoUrl ?? existingByUrl.companyLogoUrl,
      locationRaw: incomingLocationRaw,
      workMode: params.extracted.workMode,
      regionTags: params.extracted.regionTags,
      employmentType: params.extracted.employmentType,
      roleCategory: params.extracted.roleCategory,
      aiTools: mergedAiTools,
      aiMentionSource: mergedAiMentionSource,
      experienceLevel: params.extracted.experienceLevel,
      salaryMin,
      salaryMax,
      salaryCurrency,
      salaryPeriod,
      requirements: params.extracted.requirements,
      summary: params.extracted.summary,
      descriptionText: params.listing.descriptionText,
      relevanceScore: params.extracted.relevanceScore,
      freshnessScore,
      rankScore,
      postedAt,
      lastSeenAt: now,
      isActive: true,
    });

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
    const mergedAiTools = mergeAiToolsUnion(
      existingByFingerprint.aiTools,
      incomingAiTools,
    );
    const mergedAiMentionSource = mergeAiMentionSource(
      existingByFingerprint.aiMentionSource,
      params.extracted.aiMentionSource,
    );
    const isHigherPrioritySource =
      params.source.priorityTier < existingByFingerprint.sourcePriority;

    const salaryMin = isHigherPrioritySource
      ? incomingSalaryMin ?? existingByFingerprint.salaryMin
      : existingByFingerprint.salaryMin ?? incomingSalaryMin;
    const salaryMax = isHigherPrioritySource
      ? incomingSalaryMax ?? existingByFingerprint.salaryMax
      : existingByFingerprint.salaryMax ?? incomingSalaryMax;
    const salaryCurrency = isHigherPrioritySource
      ? incomingSalaryCurrency ?? existingByFingerprint.salaryCurrency
      : existingByFingerprint.salaryCurrency ?? incomingSalaryCurrency;
    const salaryPeriod = isHigherPrioritySource
      ? incomingSalaryPeriod ?? existingByFingerprint.salaryPeriod
      : existingByFingerprint.salaryPeriod ?? incomingSalaryPeriod;
    const companyWebsite = isHigherPrioritySource
      ? incomingCompanyWebsite ?? existingByFingerprint.companyWebsite
      : existingByFingerprint.companyWebsite ?? incomingCompanyWebsite;
    const companyLogoUrl = isHigherPrioritySource
      ? incomingCompanyLogoUrl ?? existingByFingerprint.companyLogoUrl
      : existingByFingerprint.companyLogoUrl ?? incomingCompanyLogoUrl;
    const postedAt = isHigherPrioritySource
      ? incomingPostedAt ?? existingByFingerprint.postedAt
      : existingByFingerprint.postedAt ?? incomingPostedAt;

    const relevanceScore = isHigherPrioritySource
      ? params.extracted.relevanceScore
      : Math.max(
          existingByFingerprint.relevanceScore,
          params.extracted.relevanceScore,
        );
    const roleCategory = isHigherPrioritySource
      ? params.extracted.roleCategory
      : existingByFingerprint.roleCategory;

    const { freshnessScore, rankScore } = computeJobScores({
      relevanceScore,
      aiMentionSource: mergedAiMentionSource,
      roleCategory,
      aiTools: mergedAiTools,
      salaryMin,
      salaryMax,
      referenceDate: postedAt ?? existingByFingerprint.firstSeenAt,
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

    if (isHigherPrioritySource) {
      patch.canonicalUrl = canonicalUrl;
      patch.contentHash = contentHash;
      patch.sourceId = params.source.id;
      patch.sourcePriority = params.source.priorityTier;
      patch.title = params.listing.title;
      patch.companyName = companyName;
      patch.locationRaw =
        incomingLocationRaw ?? existingByFingerprint.locationRaw;
      patch.workMode = params.extracted.workMode;
      patch.regionTags =
        params.extracted.regionTags.length > 0
          ? params.extracted.regionTags
          : existingByFingerprint.regionTags;
      patch.employmentType = params.extracted.employmentType;
      patch.roleCategory = params.extracted.roleCategory;
      patch.experienceLevel = params.extracted.experienceLevel;
      patch.requirements =
        params.extracted.requirements.length > 0
          ? params.extracted.requirements
          : existingByFingerprint.requirements;
      patch.summary = params.extracted.summary;
      patch.descriptionText = params.listing.descriptionText;
    }

    await store.updateJobById(existingByFingerprint.id, patch);
    return "deduped";
  }

  const { freshnessScore, rankScore } = computeJobScores({
    relevanceScore: params.extracted.relevanceScore,
    aiMentionSource: params.extracted.aiMentionSource,
    roleCategory: params.extracted.roleCategory,
    aiTools: incomingAiTools,
    salaryMin: incomingSalaryMin,
    salaryMax: incomingSalaryMax,
    referenceDate: incomingPostedAt ?? now,
    now,
  });

  await store.insertJob({
    canonicalUrl,
    fingerprint,
    contentHash,
    sourceId: params.source.id,
    sourcePriority: params.source.priorityTier,
    title: params.listing.title,
    companyName,
    companyWebsite: incomingCompanyWebsite,
    companyLogoUrl: incomingCompanyLogoUrl,
    locationRaw: incomingLocationRaw,
    workMode: params.extracted.workMode,
    regionTags: params.extracted.regionTags,
    employmentType: params.extracted.employmentType,
    roleCategory: params.extracted.roleCategory,
    aiTools: incomingAiTools,
    aiMentionSource: params.extracted.aiMentionSource,
    experienceLevel: params.extracted.experienceLevel,
    salaryMin: incomingSalaryMin,
    salaryMax: incomingSalaryMax,
    salaryCurrency: incomingSalaryCurrency,
    salaryPeriod: incomingSalaryPeriod,
    requirements: params.extracted.requirements,
    summary: params.extracted.summary,
    descriptionText: params.listing.descriptionText,
    relevanceScore: params.extracted.relevanceScore,
    freshnessScore,
    rankScore,
    postedAt: incomingPostedAt,
    firstSeenAt: now,
    lastSeenAt: now,
    isActive: true,
  });

  return "inserted";
}

async function refreshActiveJobScores(
  store: IngestionStore,
  now: Date,
): Promise<void> {
  const activeJobs = await store.listActiveJobsForScoring();
  const updates: Array<{
    id: string;
    freshnessScore: number;
    rankScore: number;
  }> = [];

  for (const job of activeJobs) {
    const { freshnessScore, rankScore } = computeJobScores({
      relevanceScore: job.relevanceScore,
      aiMentionSource: job.aiMentionSource,
      roleCategory: job.roleCategory,
      aiTools: job.aiTools,
      salaryMin: job.salaryMin,
      salaryMax: job.salaryMax,
      referenceDate: job.postedAt ?? job.firstSeenAt,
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
}

interface CandidateForExtraction {
  listing: RawJobListing;
  canonicalUrl: string;
  contentHash: string;
  existingByUrl: StoredJobRecord | null;
}

/**
 * Executes the full ingestion pipeline across active sources with hash short-circuiting,
 * Stage 1 pre-filtering, bounded-concurrency Gemini extraction, cross-source deduplication,
 * circuit-breaking on failing sources, score refreshes, and audit logging in `ingestion_runs`.
 */
export async function runIngestionPipeline(
  options: RunIngestionPipelineOptions,
): Promise<IngestionSummary> {
  const now = options.now ?? new Date();
  const concurrency = options.concurrency ?? DEFAULT_GEMINI_CONCURRENCY;
  const store =
    options.store ?? createDrizzleIngestionStore(options.db ?? getDb());
  const extractJob = options.extractJob ?? extractJobWithGemini;
  const getConnectorFn = options.getConnectorFn ?? getConnector;

  const run = await store.createIngestionRun(options.trigger, now);

  let sourcesChecked = 0;
  let rawFetched = 0;
  let preFiltered = 0;
  let llmExtracted = 0;
  let deduped = 0;
  let newInserted = 0;
  let updated = 0;
  const expiredMarked = 0;
  const errors: IngestionRunError[] = [];

  try {
    const activeSources = await store.listActiveSources(options.sourceLimit);

    for (const source of activeSources) {
      sourcesChecked += 1;

      try {
        const connector = getConnectorFn(source.connectorType);
        const listings = await connector.fetchListings(source);
        rawFetched += listings.length;

        const candidates: CandidateForExtraction[] = [];

        for (const listing of listings) {
          const canonicalUrl = canonicalizeUrl(listing.applyUrl);
          if (!canonicalUrl) {
            continue;
          }

          const contentHash = computeContentHash(
            listing.title,
            listing.descriptionText,
          );
          const existingByUrl = await store.findJobByCanonicalUrl(canonicalUrl);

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

        const extractionOutcomes = await mapWithConcurrency(
          candidates,
          concurrency,
          async (candidate) => {
            try {
              const extracted = await extractJob(candidate.listing);
              return { candidate, extracted, error: null as string | null };
            } catch (error) {
              const message =
                error instanceof Error ? error.message : String(error);
              return { candidate, extracted: null, error: message };
            }
          },
        );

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
              await store.updateJobById(item.candidate.existingByUrl.id, {
                isActive: false,
                lastSeenAt: now,
              });
            }
            continue;
          }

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
        }

        await store.recordSourceSuccess(source.id, now);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        errors.push({ sourceId: source.id, message });
        await store.recordSourceFailure(source.id, message, now);
      }
    }

    await refreshActiveJobScores(store, now);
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
