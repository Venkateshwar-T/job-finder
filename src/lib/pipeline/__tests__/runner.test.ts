import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PgDialect } from "drizzle-orm/pg-core";
import { computeContentHash, computeFingerprint } from "../canonicalize";
import {
  createDrizzleIngestionStore,
  runIngestionPipeline,
  upsertExtractedJob,
  type IngestionStore,
  type RunnerSourceRecord,
  type StoredJobRecord,
} from "../runner";
import type { IngestionRunError, IngestionTrigger } from "@/db";
import type {
  ConnectorType,
  ExtractedJobData,
  RawJobListing,
  SourceConnector,
} from "../types";

const mockRunIngestionPipeline = vi.fn();

interface InMemoryRunRow {
  id: string;
  trigger: IngestionTrigger;
  startedAt: Date;
  finishedAt: Date | null;
  sourcesChecked: number;
  rawFetched: number;
  preFiltered: number;
  llmExtracted: number;
  deduped: number;
  newInserted: number;
  expiredMarked: number;
  errors: IngestionRunError[];
}

function createInMemoryStore(seed: {
  sources?: RunnerSourceRecord[];
  jobs?: StoredJobRecord[];
} = {}) {
  const sources = (seed.sources ?? []).map((s) => ({
    ...s,
    config: { ...s.config },
  }));
  const jobs = (seed.jobs ?? []).map((j) => ({
    ...j,
    aiTools: [...j.aiTools],
    regionTags: [...j.regionTags],
    requirements: [...j.requirements],
  }));
  const runs: InMemoryRunRow[] = [];
  let idCounter = 1;

  const store: IngestionStore = {
    async listActiveSources(limit?: number) {
      const active = sources
        .filter((s) => s.isActive)
        .sort((a, b) => {
          const aTime = a.lastFetchedAt?.getTime() ?? -Infinity;
          const bTime = b.lastFetchedAt?.getTime() ?? -Infinity;
          if (aTime !== bTime) return aTime - bTime;
          return a.priorityTier - b.priorityTier;
        });
      return limit !== undefined ? active.slice(0, limit) : active;
    },

    async recordSourceSuccess(sourceId: string, fetchedAt: Date) {
      const source = sources.find((s) => s.id === sourceId);
      if (!source) return;
      source.lastFetchedAt = fetchedAt;
      source.lastStatus = "ok";
      source.lastError = null;
      source.consecutiveFailures = 0;
    },

    async updateSourceConfig(sourceId: string, config: Record<string, unknown>) {
      const source = sources.find((s) => s.id === sourceId);
      if (!source) return;
      source.config = { ...config };
    },

    async recordSourceFailure(
      sourceId: string,
      errorMessage: string,
      fetchedAt: Date,
    ) {
      const source = sources.find((s) => s.id === sourceId);
      if (!source) {
        return { consecutiveFailures: 0, deactivated: false };
      }
      source.consecutiveFailures += 1;
      source.lastFetchedAt = fetchedAt;
      source.lastStatus = "error";
      source.lastError = errorMessage;
      let deactivated = false;
      if (source.consecutiveFailures >= 10) {
        source.isActive = false;
        deactivated = true;
      }
      return {
        consecutiveFailures: source.consecutiveFailures,
        deactivated,
      };
    },

    async createIngestionRun(trigger: IngestionTrigger, startedAt: Date) {
      const id = `run-${idCounter++}`;
      runs.push({
        id,
        trigger,
        startedAt,
        finishedAt: null,
        sourcesChecked: 0,
        rawFetched: 0,
        preFiltered: 0,
        llmExtracted: 0,
        deduped: 0,
        newInserted: 0,
        expiredMarked: 0,
        errors: [],
      });
      return { id };
    },

    async finalizeIngestionRun(runId, data) {
      const run = runs.find((r) => r.id === runId);
      if (!run) return;
      Object.assign(run, {
        finishedAt: data.finishedAt,
        sourcesChecked: data.sourcesChecked,
        rawFetched: data.rawFetched,
        preFiltered: data.preFiltered,
        llmExtracted: data.llmExtracted,
        deduped: data.deduped,
        newInserted: data.newInserted,
        expiredMarked: data.expiredMarked,
        errors: [...data.errors],
      });
    },

    async findJobByCanonicalUrl(canonicalUrl: string) {
      return jobs.find((j) => j.canonicalUrl === canonicalUrl) ?? null;
    },

    async findRecentJobByFingerprint(fingerprint: string, since: Date) {
      const matches = jobs
        .filter(
          (j) =>
            j.fingerprint === fingerprint &&
            j.isActive &&
            j.lastSeenAt.getTime() >= since.getTime(),
        )
        .sort((a, b) => {
          if (a.sourcePriority !== b.sourcePriority) {
            return a.sourcePriority - b.sourcePriority;
          }
          return b.lastSeenAt.getTime() - a.lastSeenAt.getTime();
        });
      return matches[0] ?? null;
    },

    async insertJob(input) {
      const id = `job-${idCounter++}`;
      const row: StoredJobRecord = { id, ...input };
      jobs.push(row);
      return row;
    },

    async updateJobById(id, patch) {
      const existing = jobs.find((j) => j.id === id);
      if (!existing) return;
      Object.assign(existing, patch);
    },

    async listActiveJobsForScoring() {
      return jobs
        .filter((j) => j.isActive)
        .map((j) => ({
          id: j.id,
          relevanceScore: j.relevanceScore,
          freshnessScore: j.freshnessScore,
          rankScore: j.rankScore,
          aiMentionSource: j.aiMentionSource,
          roleCategory: j.roleCategory,
          aiTools: [...j.aiTools],
          salaryMin: j.salaryMin,
          salaryMax: j.salaryMax,
          postedAt: j.postedAt,
          firstSeenAt: j.firstSeenAt,
        }));
    },

    async updateJobScores(updates) {
      for (const item of updates) {
        const job = jobs.find((j) => j.id === item.id);
        if (job) {
          job.freshnessScore = item.freshnessScore;
          job.rankScore = item.rankScore;
        }
      }
    },
  };

  return { store, sources, jobs, runs };
}

function makeExtracted(
  overrides: Partial<ExtractedJobData> = {},
): ExtractedJobData {
  return {
    isRelevantCreativeRole: true,
    roleCategory: "ai_video_editor",
    employmentType: "full_time",
    workMode: "remote",
    locationRaw: "Remote",
    regionTags: ["Global Remote"],
    experienceLevel: "mid",
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    salaryPeriod: null,
    companyName: "Acme Studios",
    companyWebsite: null,
    aiTools: ["Runway"],
    aiMentionSource: "title",
    requirements: ["3+ years editing"],
    summary: "Edit short-form AI video campaigns using Runway.",
    relevanceScore: 92,
    ...overrides,
  };
}

function makeSource(
  overrides: Partial<RunnerSourceRecord> = {},
): RunnerSourceRecord {
  return {
    id: "source-1",
    name: "Acme Greenhouse",
    connectorType: "greenhouse",
    priorityTier: 1,
    config: { boardToken: "acme" },
    isActive: true,
    lastFetchedAt: null,
    lastStatus: null,
    lastError: null,
    consecutiveFailures: 0,
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("upsertExtractedJob", () => {
  it("promotes tier-1 ATS match over existing tier-3 aggregator job by fingerprint within 45 days without inserting a second row", async () => {
    const now = new Date("2026-12-06T12:00:00Z");
    const tenDaysAgo = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000);
    const fingerprint = computeFingerprint(
      "Acme",
      "AI Video Editor (Remote)",
      "remote",
    );

    const existingAggregatorJob: StoredJobRecord = {
      id: "job-agg-1",
      canonicalUrl: "https://remoteok.com/l/99",
      fingerprint,
      contentHash: computeContentHash(
        "AI Video Editor (Remote)",
        "Aggregator summary with CapCut.",
      ),
      sourceId: "source-remoteok",
      sourcePriority: 3,
      title: "AI Video Editor (Remote)",
      companyName: "Acme",
      companyWebsite: null,
      companyLogoUrl: "https://remoteok.com/logo.png",
      locationRaw: "Remote",
      workMode: "remote",
      regionTags: ["Global Remote"],
      employmentType: "full_time",
      roleCategory: "ai_video_editor",
      aiTools: ["CapCut"],
      aiMentionSource: "title",
      experienceLevel: "mid",
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: null,
      salaryPeriod: null,
      requirements: ["CapCut"],
      summary: "Aggregator listing.",
      descriptionText: "Aggregator summary with CapCut.",
      relevanceScore: 88,
      freshnessScore: 40,
      rankScore: 70,
      postedAt: tenDaysAgo,
      firstSeenAt: tenDaysAgo,
      lastSeenAt: tenDaysAgo,
      isActive: true,
    };

    const { store, jobs } = createInMemoryStore({
      jobs: [existingAggregatorJob],
    });

    const greenhouseListing: RawJobListing = {
      title: "AI Video Editor",
      companyName: "Acme Inc.",
      companyWebsite: "https://acme.ai",
      applyUrl: "https://boards.greenhouse.io/acme/jobs/123?utm_source=test",
      locationRaw: "Remote (US)",
      descriptionText:
        "Join Acme to produce generative video ads with Runway and CapCut.",
      postedAt: new Date(now.getTime() - 12 * 60 * 60 * 1000),
    };

    const outcome = await upsertExtractedJob({
      store,
      source: { id: "source-gh", priorityTier: 1 },
      listing: greenhouseListing,
      extracted: makeExtracted({
        companyName: "Acme Inc.",
        companyWebsite: "https://acme.ai",
        aiTools: ["Runway", "capcut"],
        salaryMin: 110000,
        salaryMax: 140000,
        salaryCurrency: "USD",
        salaryPeriod: "year",
        relevanceScore: 95,
      }),
      now,
    });

    expect(outcome).toBe("deduped");
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      id: "job-agg-1",
      canonicalUrl: "https://boards.greenhouse.io/acme/jobs/123",
      sourceId: "source-gh",
      sourcePriority: 1,
      companyWebsite: "https://acme.ai",
      salaryMin: 110000,
      salaryMax: 140000,
      salaryCurrency: "USD",
      salaryPeriod: "year",
      lastSeenAt: now,
      isActive: true,
    });
    expect(jobs[0].aiTools).toEqual(["CapCut", "Runway"]);
  });

  it("does not downgrade tier-1 job when an incoming tier-3 aggregator job matches by fingerprint", async () => {
    const now = new Date("2026-12-06T12:00:00Z");
    const fingerprint = computeFingerprint("Acme", "Video Editor", "remote");

    const { store, jobs } = createInMemoryStore({
      jobs: [
        {
          id: "job-gh-1",
          canonicalUrl: "https://boards.greenhouse.io/acme/jobs/123",
          fingerprint,
          contentHash: "hash-gh",
          sourceId: "source-gh",
          sourcePriority: 1,
          title: "Video Editor",
          companyName: "Acme",
          companyWebsite: "https://acme.ai",
          companyLogoUrl: null,
          locationRaw: "Remote",
          workMode: "remote",
          regionTags: ["US"],
          employmentType: "full_time",
          roleCategory: "video_editor",
          aiTools: ["Runway"],
          aiMentionSource: "description_only",
          experienceLevel: "mid",
          salaryMin: null,
          salaryMax: null,
          salaryCurrency: null,
          salaryPeriod: null,
          requirements: [],
          summary: "Direct ATS job.",
          descriptionText: "Use Runway.",
          relevanceScore: 90,
          freshnessScore: 85,
          rankScore: 85,
          postedAt: now,
          firstSeenAt: now,
          lastSeenAt: now,
          isActive: true,
        },
      ],
    });

    const outcome = await upsertExtractedJob({
      store,
      source: { id: "source-remoteok", priorityTier: 3 },
      listing: {
        title: "Video Editor",
        companyName: "Acme",
        applyUrl: "https://remoteok.com/l/99",
        descriptionText: "Use Runway and ElevenLabs.",
      },
      extracted: makeExtracted({
        companyName: "Acme",
        aiTools: ["ElevenLabs"],
        salaryMin: 90000,
        salaryMax: 110000,
        salaryCurrency: "USD",
        salaryPeriod: "year",
      }),
      now,
    });

    expect(outcome).toBe("deduped");
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      canonicalUrl: "https://boards.greenhouse.io/acme/jobs/123",
      sourceId: "source-gh",
      sourcePriority: 1,
      salaryMin: 90000,
      salaryMax: 110000,
    });
    expect(jobs[0].aiTools).toEqual(["Runway", "ElevenLabs"]);
  });

  it("inserts a new row when matching fingerprint is outside the 45-day dedup window", async () => {
    const now = new Date("2026-12-06T12:00:00Z");
    const sixtyDaysAgo = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000);
    const fingerprint = computeFingerprint("Acme", "Video Editor", "remote");

    const { store, jobs } = createInMemoryStore({
      jobs: [
        {
          id: "job-old",
          canonicalUrl: "https://remoteok.com/l/12",
          fingerprint,
          contentHash: "old-hash",
          sourceId: "source-remoteok",
          sourcePriority: 3,
          title: "Video Editor",
          companyName: "Acme",
          companyWebsite: null,
          companyLogoUrl: null,
          locationRaw: "Remote",
          workMode: "remote",
          regionTags: [],
          employmentType: "full_time",
          roleCategory: "video_editor",
          aiTools: [],
          aiMentionSource: "none",
          experienceLevel: "mid",
          salaryMin: null,
          salaryMax: null,
          salaryCurrency: null,
          salaryPeriod: null,
          requirements: [],
          summary: "Old posting.",
          descriptionText: "Old posting.",
          relevanceScore: 80,
          freshnessScore: 5,
          rankScore: 40,
          postedAt: sixtyDaysAgo,
          firstSeenAt: sixtyDaysAgo,
          lastSeenAt: sixtyDaysAgo,
          isActive: false,
        },
      ],
    });

    const outcome = await upsertExtractedJob({
      store,
      source: { id: "source-gh", priorityTier: 1 },
      listing: {
        title: "Video Editor",
        companyName: "Acme",
        applyUrl: "https://boards.greenhouse.io/acme/jobs/789",
        descriptionText: "Fresh posting using Runway.",
        postedAt: now,
      },
      extracted: makeExtracted(),
      now,
    });

    expect(outcome).toBe("inserted");
    expect(jobs).toHaveLength(2);
  });

  it("ignores inactive jobs when matching by fingerprint within 45 days and filters isActive = true in Drizzle store", async () => {
    const now = new Date("2026-12-06T12:00:00Z");
    const fiveDaysAgo = new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000);
    const fingerprint = computeFingerprint("Acme", "Video Editor", "remote");

    const { store, jobs } = createInMemoryStore({
      jobs: [
        {
          id: "job-inactive-recent",
          canonicalUrl: "https://remoteok.com/l/dead",
          fingerprint,
          contentHash: "old-hash",
          sourceId: "source-remoteok",
          sourcePriority: 3,
          title: "Video Editor",
          companyName: "Acme",
          companyWebsite: null,
          companyLogoUrl: null,
          locationRaw: "Remote",
          workMode: "remote",
          regionTags: [],
          employmentType: "full_time",
          roleCategory: "video_editor",
          aiTools: [],
          aiMentionSource: "none",
          experienceLevel: "mid",
          salaryMin: null,
          salaryMax: null,
          salaryCurrency: null,
          salaryPeriod: null,
          requirements: [],
          summary: "Expired posting.",
          descriptionText: "Expired posting.",
          relevanceScore: 80,
          freshnessScore: 50,
          rankScore: 60,
          postedAt: fiveDaysAgo,
          firstSeenAt: fiveDaysAgo,
          lastSeenAt: fiveDaysAgo,
          isActive: false,
        },
      ],
    });

    const outcome = await upsertExtractedJob({
      store,
      source: { id: "source-gh", priorityTier: 1 },
      listing: {
        title: "Video Editor",
        companyName: "Acme",
        applyUrl: "https://boards.greenhouse.io/acme/jobs/999",
        descriptionText: "Fresh posting using Runway.",
        postedAt: now,
      },
      extracted: makeExtracted({ companyName: "Acme" }),
      now,
    });

    expect(outcome).toBe("inserted");
    expect(jobs).toHaveLength(2);

    // Verify Drizzle store query enforces isActive = true
    let capturedWhere: unknown;
    const mockDb = {
      select: () => ({
        from: () => ({
          where: (cond: unknown) => {
            capturedWhere = cond;
            return {
              orderBy: () => ({
                limit: async () => [],
              }),
            };
          },
        }),
      }),
    };
    const drizzleStore = createDrizzleIngestionStore(mockDb as never);
    await drizzleStore.findRecentJobByFingerprint(fingerprint, fiveDaysAgo);
    const compiled = new PgDialect().sqlToQuery(capturedWhere as never);
    expect(compiled.sql).toContain('"jobs"."is_active" = $');
    expect(compiled.params).toContain(true);
  });

  it("preserves Tier-1 ATS metadata on canonicalUrl match when a lower-priority Tier-3 aggregator ingests the same URL", async () => {
    const earlier = new Date("2026-12-04T12:00:00Z");
    const now = new Date("2026-12-06T12:00:00Z");
    const canonicalUrl = "https://boards.greenhouse.io/acme/jobs/123";
    const tier1ContentHash = computeContentHash(
      "Senior AI Video Editor",
      "Full Tier-1 Greenhouse description with Runway, After Effects, and detailed requirements.",
    );

    const { store, jobs } = createInMemoryStore({
      jobs: [
        {
          id: "job-gh-1",
          canonicalUrl,
          fingerprint: computeFingerprint("Acme Studios", "Senior AI Video Editor", "hybrid"),
          contentHash: tier1ContentHash,
          sourceId: "source-gh",
          sourcePriority: 1,
          title: "Senior AI Video Editor",
          companyName: "Acme Studios",
          companyWebsite: "https://acme.ai",
          companyLogoUrl: null,
          locationRaw: "Los Angeles, CA (Hybrid)",
          workMode: "hybrid",
          regionTags: ["US", "Los Angeles"],
          employmentType: "full_time",
          roleCategory: "ai_video_editor",
          aiTools: ["Runway"],
          aiMentionSource: "title",
          experienceLevel: "senior",
          salaryMin: null,
          salaryMax: null,
          salaryCurrency: null,
          salaryPeriod: null,
          requirements: ["5+ years editing", "Runway Gen-3"],
          summary: "Rich Tier-1 ATS summary for Senior AI Video Editor.",
          descriptionText:
            "Full Tier-1 Greenhouse description with Runway, After Effects, and detailed requirements.",
          relevanceScore: 96,
          freshnessScore: 85,
          rankScore: 90,
          postedAt: earlier,
          firstSeenAt: earlier,
          lastSeenAt: earlier,
          isActive: true,
        },
      ],
    });

    const outcome = await upsertExtractedJob({
      store,
      source: { id: "source-remoteok", priorityTier: 3 },
      listing: {
        title: "AI Video Editor (Aggregator Copy)",
        companyName: "Acme",
        applyUrl: `${canonicalUrl}?utm_source=remoteok`,
        locationRaw: null,
        descriptionText: "Short aggregator blurb mentioning HeyGen.",
      },
      extracted: makeExtracted({
        companyName: "Acme",
        locationRaw: null,
        workMode: "remote",
        regionTags: ["Global Remote"],
        employmentType: "contract",
        roleCategory: "video_editor",
        experienceLevel: "entry",
        aiTools: ["HeyGen", "runway"],
        aiMentionSource: "description_only",
        salaryMin: 120000,
        salaryMax: 150000,
        salaryCurrency: "USD",
        salaryPeriod: "year",
        requirements: ["Short aggregator requirement"],
        summary: "Shorter Tier-3 summary.",
        relevanceScore: 70,
      }),
      now,
    });

    expect(outcome).toBe("updated");
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      id: "job-gh-1",
      canonicalUrl,
      contentHash: tier1ContentHash,
      sourceId: "source-gh",
      sourcePriority: 1,
      title: "Senior AI Video Editor",
      companyName: "Acme Studios",
      locationRaw: "Los Angeles, CA (Hybrid)",
      workMode: "hybrid",
      regionTags: ["US", "Los Angeles"],
      employmentType: "full_time",
      roleCategory: "ai_video_editor",
      experienceLevel: "senior",
      requirements: ["5+ years editing", "Runway Gen-3"],
      summary: "Rich Tier-1 ATS summary for Senior AI Video Editor.",
      descriptionText:
        "Full Tier-1 Greenhouse description with Runway, After Effects, and detailed requirements.",
      relevanceScore: 96,
      salaryMin: 120000,
      salaryMax: 150000,
      salaryCurrency: "USD",
      salaryPeriod: "year",
      lastSeenAt: now,
      isActive: true,
    });
    expect(jobs[0].aiTools).toEqual(["Runway", "HeyGen"]);
  });
});

describe("runIngestionPipeline", () => {
  it("short-circuits identical contentHash without calling Gemini and reactivates + updates lastSeenAt", async () => {
    const now = new Date("2026-12-06T12:00:00Z");
    const earlier = new Date("2026-12-01T12:00:00Z");
    const title = "AI Video Editor";
    const descriptionText = "Edit short-form videos with Runway and Premiere Pro.";
    const contentHash = computeContentHash(title, descriptionText);

    const { store, jobs, runs } = createInMemoryStore({
      sources: [makeSource({ id: "src-gh", connectorType: "greenhouse" })],
      jobs: [
        {
          id: "job-existing",
          canonicalUrl: "https://boards.greenhouse.io/acme/jobs/101",
          fingerprint: computeFingerprint("Acme", title, "remote"),
          contentHash,
          sourceId: "src-gh",
          sourcePriority: 1,
          title,
          companyName: "Acme",
          companyWebsite: "https://acme.ai",
          companyLogoUrl: null,
          locationRaw: "Remote",
          workMode: "remote",
          regionTags: ["US"],
          employmentType: "full_time",
          roleCategory: "ai_video_editor",
          aiTools: ["Runway"],
          aiMentionSource: "title",
          experienceLevel: "mid",
          salaryMin: null,
          salaryMax: null,
          salaryCurrency: null,
          salaryPeriod: null,
          requirements: [],
          summary: "Existing summary.",
          descriptionText,
          relevanceScore: 92,
          freshnessScore: 65,
          rankScore: 80,
          postedAt: now,
          firstSeenAt: earlier,
          lastSeenAt: earlier,
          isActive: false,
        },
      ],
    });

    const extractSpy = vi.fn<() => Promise<ExtractedJobData>>();
    const connector: SourceConnector = {
      type: "greenhouse",
      fetchListings: async () => [
        {
          title,
          companyName: "Acme",
          applyUrl:
            "https://boards.greenhouse.io/acme/jobs/101?utm_source=linkedin",
          descriptionText,
        },
      ],
    };

    const summary = await runIngestionPipeline({
      trigger: "cli",
      store,
      extractJob: extractSpy,
      getConnectorFn: () => connector,
      now,
    });

    expect(extractSpy).not.toHaveBeenCalled();
    expect(summary.rawFetched).toBe(1);
    expect(summary.llmExtracted).toBe(0);
    expect(summary.deduped).toBe(1);
    expect(jobs[0].isActive).toBe(true);
    expect(jobs[0].lastSeenAt).toEqual(now);
    // Freshness & rank refreshed for newly reactivated job (postedAt = now -> freshness 100)
    expect(jobs[0].freshnessScore).toBe(100);
    expect(runs).toHaveLength(1);
    expect(runs[0].finishedAt).toBeInstanceOf(Date);
  });

  it("isolates single-source failures into ingestion_runs.errors and opens circuit breaker after 10 consecutive failures", async () => {
    const now = new Date("2026-12-06T12:00:00Z");
    const { store, sources, jobs, runs } = createInMemoryStore({
      sources: [
        makeSource({
          id: "src-flaky",
          name: "Flaky Board",
          connectorType: "lever",
          consecutiveFailures: 9,
          isActive: true,
        }),
        makeSource({
          id: "src-healthy",
          name: "Healthy Board",
          connectorType: "greenhouse",
          consecutiveFailures: 0,
          isActive: true,
        }),
      ],
    });

    const getConnectorFn = (type: ConnectorType): SourceConnector => {
      if (type === "lever") {
        return {
          type: "lever",
          fetchListings: async () => {
            throw new Error("HTTP 503 Service Unavailable");
          },
        };
      }
      return {
        type: "greenhouse",
        fetchListings: async () => [
          {
            title: "Social Media Video Editor",
            companyName: "Studio Glow",
            applyUrl: "https://boards.greenhouse.io/studioglow/jobs/555",
            descriptionText:
              "Produce Reels and TikToks using Premiere Pro and Runway.",
            postedAt: now,
          },
        ],
      };
    };

    const extractSpy = vi.fn(async () =>
      makeExtracted({
        companyName: "Studio Glow",
        roleCategory: "video_editor",
        aiTools: ["Runway"],
        aiMentionSource: "description_only",
      }),
    );

    const summary = await runIngestionPipeline({
      trigger: "github_actions",
      store,
      extractJob: extractSpy,
      getConnectorFn,
      now,
    });

    expect(summary.sourcesChecked).toBe(2);
    expect(summary.errors).toEqual([
      {
        sourceId: "src-flaky",
        message: "HTTP 503 Service Unavailable",
      },
    ]);
    expect(summary.newInserted).toBe(1);
    expect(jobs).toHaveLength(1);

    const flaky = sources.find((s) => s.id === "src-flaky");
    expect(flaky?.consecutiveFailures).toBe(10);
    expect(flaky?.isActive).toBe(false);
    expect(flaky?.lastStatus).toBe("error");
    expect(flaky?.lastError).toBe("HTTP 503 Service Unavailable");

    const healthy = sources.find((s) => s.id === "src-healthy");
    expect(healthy?.consecutiveFailures).toBe(0);
    expect(healthy?.isActive).toBe(true);
    expect(healthy?.lastStatus).toBe("ok");

    expect(runs[0].errors).toEqual(summary.errors);
    expect(runs[0].finishedAt).toBeInstanceOf(Date);
  });

  it("caps Gemini extraction concurrency to 4 and refreshes active job scores", async () => {
    const now = new Date("2026-12-06T12:00:00Z");
    const staleDate = new Date(now.getTime() - 20 * 24 * 60 * 60 * 1000);

    const { store, jobs } = createInMemoryStore({
      sources: [makeSource({ id: "src-gh", connectorType: "greenhouse" })],
      jobs: [
        {
          id: "job-decay",
          canonicalUrl: "https://boards.greenhouse.io/acme/jobs/decay",
          fingerprint: "fp-decay",
          contentHash: "hash-decay",
          sourceId: "src-gh",
          sourcePriority: 1,
          title: "Creative Producer",
          companyName: "Acme",
          companyWebsite: null,
          companyLogoUrl: null,
          locationRaw: "Remote",
          workMode: "remote",
          regionTags: [],
          employmentType: "full_time",
          roleCategory: "other_creative",
          aiTools: ["Midjourney"],
          aiMentionSource: "description_only",
          experienceLevel: "mid",
          salaryMin: null,
          salaryMax: null,
          salaryCurrency: null,
          salaryPeriod: null,
          requirements: [],
          summary: "Creative producer.",
          descriptionText: "Uses Midjourney.",
          relevanceScore: 80,
          freshnessScore: 100, // Stale cached score from 20 days ago
          rankScore: 91,
          postedAt: staleDate,
          firstSeenAt: staleDate,
          lastSeenAt: now,
          isActive: true,
        },
      ],
    });

    const listings: RawJobListing[] = Array.from({ length: 7 }, (_, i) => ({
      title: `AI Video Editor #${i + 1}`,
      companyName: `Studio ${i + 1}`,
      applyUrl: `https://boards.greenhouse.io/acme/jobs/${i + 1}`,
      descriptionText: "Edit video with Runway and After Effects.",
      postedAt: now,
    }));

    let inFlight = 0;
    let peakInFlight = 0;
    const extractSpy = vi.fn(async (listing: RawJobListing) => {
      inFlight += 1;
      peakInFlight = Math.max(peakInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 10));
      inFlight -= 1;
      return makeExtracted({ companyName: listing.companyName });
    });

    const summary = await runIngestionPipeline({
      trigger: "cli",
      maxJobAgeDays: 30,
      store,
      extractJob: extractSpy,
      getConnectorFn: () => ({
        type: "greenhouse",
        fetchListings: async () => listings,
      }),
      now,
    });

    expect(summary.llmExtracted).toBe(7);
    expect(summary.newInserted).toBe(7);
    expect(peakInFlight).toBeLessThanOrEqual(4);
    expect(peakInFlight).toBeGreaterThan(1);

    const decayed = jobs.find((j) => j.id === "job-decay");
    expect(decayed?.freshnessScore).toBe(20);
    // 80*0.45 (36) + 20*0.40 (8) + 100*0.15 (15) - 10 (other_creative penalty) = 49
    expect(decayed?.rankScore).toBe(49);
  });

  it("finalizes ingestion_runs row even when an unexpected error occurs", async () => {
    const now = new Date("2026-12-06T12:00:00Z");
    const { store, runs } = createInMemoryStore();
    store.listActiveSources = async () => {
      throw new Error("Database connection lost");
    };

    await expect(
      runIngestionPipeline({
        trigger: "cron_api",
        store,
        now,
      }),
    ).rejects.toThrow("Database connection lost");

    expect(runs).toHaveLength(1);
    expect(runs[0].finishedAt).toBeInstanceOf(Date);
    expect(runs[0].errors).toEqual([
      { sourceId: "pipeline", message: "Database connection lost" },
    ]);
  });

  it("deduplicates duplicate canonicalUrls within a single feed before extraction", async () => {
    const now = new Date("2026-12-06T12:00:00Z");
    const { store, jobs } = createInMemoryStore({
      sources: [makeSource({ id: "src-gh", connectorType: "greenhouse" })],
    });

    const extractSpy = vi.fn(async () => makeExtracted({ companyName: "Acme" }));
    const summary = await runIngestionPipeline({
      trigger: "cli",
      store,
      extractJob: extractSpy,
      getConnectorFn: () => ({
        type: "greenhouse",
        fetchListings: async () => [
          {
            title: "AI Video Editor",
            companyName: "Acme",
            applyUrl: "https://boards.greenhouse.io/acme/jobs/101?utm_source=feed1",
            descriptionText: "Edit video with Runway and After Effects.",
            postedAt: now,
          },
          {
            title: "AI Video Editor",
            companyName: "Acme",
            applyUrl: "https://boards.greenhouse.io/acme/jobs/101?utm_source=feed2",
            descriptionText: "Edit video with Runway and After Effects.",
            postedAt: now,
          },
        ],
      }),
      now,
    });

    expect(extractSpy).toHaveBeenCalledTimes(1);
    expect(summary.llmExtracted).toBe(1);
    expect(summary.newInserted).toBe(1);
    expect(jobs).toHaveLength(1);
  });

  it("increments expiredMarked when an existing active job is deactivated by isRelevantCreativeRole: false", async () => {
    const now = new Date("2026-12-06T12:00:00Z");
    const earlier = new Date("2026-12-01T12:00:00Z");
    const canonicalUrl = "https://boards.greenhouse.io/acme/jobs/reclassified";

    const { store, jobs, runs } = createInMemoryStore({
      sources: [makeSource({ id: "src-gh", connectorType: "greenhouse" })],
      jobs: [
        {
          id: "job-active-1",
          canonicalUrl,
          fingerprint: computeFingerprint("Acme", "Video Editor", "remote"),
          contentHash: "old-content-hash",
          sourceId: "src-gh",
          sourcePriority: 1,
          title: "Video Editor",
          companyName: "Acme",
          companyWebsite: null,
          companyLogoUrl: null,
          locationRaw: "Remote",
          workMode: "remote",
          regionTags: [],
          employmentType: "full_time",
          roleCategory: "video_editor",
          aiTools: [],
          aiMentionSource: "none",
          experienceLevel: "mid",
          salaryMin: null,
          salaryMax: null,
          salaryCurrency: null,
          salaryPeriod: null,
          requirements: [],
          summary: "Old summary.",
          descriptionText: "Old description.",
          relevanceScore: 80,
          freshnessScore: 80,
          rankScore: 80,
          postedAt: earlier,
          firstSeenAt: earlier,
          lastSeenAt: earlier,
          isActive: true,
        },
      ],
    });

    const summary = await runIngestionPipeline({
      trigger: "cli",
      store,
      extractJob: async () =>
        makeExtracted({
          isRelevantCreativeRole: false,
          relevanceScore: 10,
        }),
      getConnectorFn: () => ({
        type: "greenhouse",
        fetchListings: async () => [
          {
            title: "Video Editor Liaison (Sales Operations)",
            companyName: "Acme",
            applyUrl: canonicalUrl,
            descriptionText: "Manage B2B sales contracts with creative agencies.",
          },
        ],
      }),
      now,
    });

    expect(summary.expiredMarked).toBe(1);
    expect(runs[0].expiredMarked).toBe(1);
    expect(jobs[0].isActive).toBe(false);
    expect(jobs[0].lastSeenAt).toEqual(now);
  });

  it("isolates per-listing DB errors in both hash-cache and extraction paths without failing the whole source", async () => {
    const now = new Date("2026-12-06T12:00:00Z");
    const earlier = new Date("2026-12-01T12:00:00Z");
    const cachedTitle = "Cached Video Editor";
    const cachedDesc = "Use Premiere Pro and Runway.";
    const cachedHash = computeContentHash(cachedTitle, cachedDesc);

    const { store, sources, jobs } = createInMemoryStore({
      sources: [makeSource({ id: "src-gh", connectorType: "greenhouse" })],
      jobs: [
        {
          id: "job-cached-fail",
          canonicalUrl: "https://boards.greenhouse.io/acme/jobs/cached-fail",
          fingerprint: computeFingerprint("Acme", cachedTitle, "remote"),
          contentHash: cachedHash,
          sourceId: "src-gh",
          sourcePriority: 1,
          title: cachedTitle,
          companyName: "Acme",
          companyWebsite: null,
          companyLogoUrl: null,
          locationRaw: "Remote",
          workMode: "remote",
          regionTags: [],
          employmentType: "full_time",
          roleCategory: "video_editor",
          aiTools: ["Runway"],
          aiMentionSource: "description_only",
          experienceLevel: "mid",
          salaryMin: null,
          salaryMax: null,
          salaryCurrency: null,
          salaryPeriod: null,
          requirements: [],
          summary: "Cached summary.",
          descriptionText: cachedDesc,
          relevanceScore: 88,
          freshnessScore: 80,
          rankScore: 84,
          postedAt: earlier,
          firstSeenAt: earlier,
          lastSeenAt: earlier,
          isActive: true,
        },
      ],
    });

    const originalUpdate = store.updateJobById.bind(store);
    store.updateJobById = async (id, patch) => {
      if (id === "job-cached-fail") {
        throw new Error("DB write failed for cached listing");
      }
      return originalUpdate(id, patch);
    };

    const originalInsert = store.insertJob.bind(store);
    store.insertJob = async (input) => {
      if (input.canonicalUrl.endsWith("/insert-fail")) {
        throw new Error("DB insert failed for listing");
      }
      return originalInsert(input);
    };

    const summary = await runIngestionPipeline({
      trigger: "cli",
      store,
      extractJob: async (listing) =>
        makeExtracted({ companyName: listing.companyName }),
      getConnectorFn: () => ({
        type: "greenhouse",
        fetchListings: async () => [
          {
            title: cachedTitle,
            companyName: "Acme",
            applyUrl: "https://boards.greenhouse.io/acme/jobs/cached-fail",
            descriptionText: cachedDesc,
          },
          {
            title: "AI Video Editor (Fails Insert)",
            companyName: "Acme",
            applyUrl: "https://boards.greenhouse.io/acme/jobs/insert-fail",
            descriptionText: "Edit video with Runway.",
          },
          {
            title: "AI Video Editor (Succeeds)",
            companyName: "Acme",
            applyUrl: "https://boards.greenhouse.io/acme/jobs/succeeds",
            descriptionText: "Edit video with Runway and Kling.",
          },
        ],
      }),
      now,
    });

    expect(summary.newInserted).toBe(1);
    expect(summary.errors).toEqual([
      { sourceId: "src-gh", message: "DB write failed for cached listing" },
      { sourceId: "src-gh", message: "DB insert failed for listing" },
    ]);
    expect(sources[0].lastStatus).toBe("ok");
    expect(sources[0].consecutiveFailures).toBe(0);
    expect(jobs.some((j) => j.canonicalUrl.endsWith("/succeeds"))).toBe(true);
  });

  it("enforces the default 30-day freshness window by skipping older listings before extraction and expiring stale active jobs", async () => {
    const now = new Date("2026-12-28T12:00:00Z");
    const staleDate = new Date(now.getTime() - 32 * 24 * 60 * 60 * 1000);
    const recentDate = new Date(now.getTime() - 18 * 24 * 60 * 60 * 1000);

    const { store, jobs } = createInMemoryStore({
      sources: [makeSource({ id: "src-gh", connectorType: "greenhouse" })],
      jobs: [
        {
          id: "job-expired-by-age",
          canonicalUrl: "https://boards.greenhouse.io/acme/jobs/old-active",
          fingerprint: "fp-old-active",
          contentHash: "hash-old-active",
          sourceId: "src-gh",
          sourcePriority: 1,
          title: "Video Editor",
          companyName: "Acme",
          companyWebsite: null,
          companyLogoUrl: null,
          locationRaw: "Remote",
          workMode: "remote",
          regionTags: [],
          employmentType: "full_time",
          roleCategory: "video_editor",
          aiTools: [],
          aiMentionSource: "none",
          experienceLevel: "mid",
          salaryMin: null,
          salaryMax: null,
          salaryCurrency: null,
          salaryPeriod: null,
          requirements: [],
          summary: "Old active role.",
          descriptionText: "Video editing.",
          relevanceScore: 80,
          freshnessScore: 40,
          rankScore: 70,
          postedAt: staleDate,
          firstSeenAt: staleDate,
          lastSeenAt: now,
          isActive: true,
        },
      ],
    });

    const extractSpy = vi.fn(async (listing: RawJobListing) =>
      makeExtracted({ companyName: listing.companyName }),
    );

    const summary = await runIngestionPipeline({
      trigger: "cli",
      store,
      extractJob: extractSpy,
      getConnectorFn: () => ({
        type: "greenhouse",
        fetchListings: async () => [
          {
            title: "Senior Video Editor (Stale)",
            companyName: "Acme",
            applyUrl: "https://boards.greenhouse.io/acme/jobs/stale-new",
            descriptionText: "Edit video with Runway.",
            postedAt: staleDate,
          },
          {
            title: "Senior Video Editor (Fresh)",
            companyName: "Acme",
            applyUrl: "https://boards.greenhouse.io/acme/jobs/fresh-new",
            descriptionText: "Edit video with Runway.",
            postedAt: recentDate,
          },
        ],
      }),
      now,
    });

    expect(extractSpy).toHaveBeenCalledTimes(1);
    expect(summary.llmExtracted).toBe(1);
    expect(summary.newInserted).toBe(1);
    expect(summary.expiredMarked).toBe(1);
    expect(jobs.find((j) => j.id === "job-expired-by-age")?.isActive).toBe(false);
  });

  it("skips serpapi/jsearch cleanly when API keys are missing and enforces cooldown + shared monthly quotaGroup caps", async () => {
    const now = new Date("2026-12-28T12:00:00Z");
    vi.stubEnv("SERPAPI_API_KEY", "");
    vi.stubEnv("RAPIDAPI_KEY", "rapid-present");

    const { store, sources } = createInMemoryStore({
      sources: [
        makeSource({
          id: "src-serp-no-key",
          connectorType: "serpapi",
          config: { query: "video editor" },
          lastFetchedAt: null,
        }),
        makeSource({
          id: "src-jsearch-cooldown",
          connectorType: "jsearch",
          config: {
            query: "video editor",
            minFetchIntervalHours: 24,
            quotaGroup: "jsearch",
            quotaGroupLimit: 2,
          },
          lastFetchedAt: new Date(now.getTime() - 12 * 60 * 60 * 1000),
        }),
        makeSource({
          id: "src-jsearch-allowed",
          connectorType: "jsearch",
          config: {
            query: "AI video editor",
            minFetchIntervalHours: 24,
            quotaGroup: "jsearch",
            quotaGroupLimit: 2,
            quotaMonth: "2026-12",
            quotaUsed: 1,
          },
          lastFetchedAt: null,
        }),
        makeSource({
          id: "src-jsearch-blocked-by-group",
          connectorType: "jsearch",
          config: {
            query: "reels editor",
            minFetchIntervalHours: 24,
            quotaGroup: "jsearch",
            quotaGroupLimit: 2,
          },
          lastFetchedAt: new Date(now.getTime() - 25 * 60 * 60 * 1000),
        }),
      ],
    });

    const fetchedIds: string[] = [];
    const summary = await runIngestionPipeline({
      trigger: "cli",
      store,
      extractJob: async () => makeExtracted(),
      getConnectorFn: (type) => ({
        type,
        async fetchListings(src) {
          fetchedIds.push(src.id);
          return [];
        },
      }),
      now,
    });

    expect(fetchedIds).toEqual(["src-jsearch-allowed"]);
    expect(summary.sourcesChecked).toBe(1);
    expect(summary.errors).toEqual([]);
    const allowed = sources.find((s) => s.id === "src-jsearch-allowed");
    expect(allowed?.config.quotaMonth).toBe("2026-12");
    expect(allowed?.config.quotaUsed).toBe(2);
  });

  it("applies strict remote video gate only to newly extracted jobs while keeping existing non-video active jobs intact", async () => {
    const now = new Date("2026-12-28T12:00:00Z");
    const { store, jobs } = createInMemoryStore({
      sources: [makeSource({ id: "src-gh", connectorType: "greenhouse" })],
      jobs: [
        {
          id: "job-legacy-demo",
          canonicalUrl: "https://example.com/legacy-social-job",
          fingerprint: "fp-legacy-demo",
          contentHash: "hash-legacy-demo",
          sourceId: "src-gh",
          sourcePriority: 1,
          title: "Social Media Manager",
          companyName: "Legacy Demo Co",
          companyWebsite: null,
          companyLogoUrl: null,
          locationRaw: "Remote",
          workMode: "remote",
          regionTags: ["Global Remote"],
          employmentType: "full_time",
          roleCategory: "social_media_manager",
          aiTools: [],
          aiMentionSource: "none",
          experienceLevel: "mid",
          salaryMin: null,
          salaryMax: null,
          salaryCurrency: null,
          salaryPeriod: null,
          requirements: [],
          summary: "Existing client demo listing.",
          descriptionText: "Manage social channels.",
          relevanceScore: 80,
          freshnessScore: 80,
          rankScore: 75,
          postedAt: new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000),
          firstSeenAt: new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000),
          lastSeenAt: now,
          isActive: true,
        },
      ],
    });

    const summary = await runIngestionPipeline({
      trigger: "cli",
      store,
      extractJobsBatch: async (listings) =>
        listings.map((listing) => {
          if (listing.title.includes("Onsite")) {
            return makeExtracted({
              companyName: listing.companyName,
              roleCategory: "video_editor",
              workMode: "onsite",
            });
          }
          if (listing.title.includes("Social")) {
            return makeExtracted({
              companyName: listing.companyName,
              roleCategory: "social_media_manager",
              workMode: "remote",
            });
          }
          return makeExtracted({
            companyName: listing.companyName,
            roleCategory: "ai_video_editor",
            workMode: "remote",
          });
        }),
      getConnectorFn: () => ({
        type: "greenhouse",
        fetchListings: async () => [
          {
            title: "Onsite Video Editor",
            companyName: "Studio A",
            applyUrl: "https://boards.greenhouse.io/a/jobs/1",
            descriptionText: "Edit video in office with Premiere Pro.",
            postedAt: now,
          },
          {
            title: "Social Video Editor",
            companyName: "Studio B",
            applyUrl: "https://boards.greenhouse.io/b/jobs/2",
            descriptionText: "Edit Reels remotely with CapCut.",
            postedAt: now,
          },
          {
            title: "Remote AI Video Editor",
            companyName: "Studio C",
            applyUrl: "https://boards.greenhouse.io/c/jobs/3",
            descriptionText: "Edit AI video remotely with Runway Gen-3.",
            postedAt: now,
          },
        ],
      }),
      now,
    });

    expect(summary.llmExtracted).toBe(3);
    expect(summary.newInserted).toBe(1);
    expect(jobs.find((j) => j.id === "job-legacy-demo")?.isActive).toBe(true);
    expect(jobs.some((j) => j.canonicalUrl.endsWith("/c/jobs/3"))).toBe(true);
    expect(jobs.some((j) => j.canonicalUrl.endsWith("/a/jobs/1"))).toBe(false);
    expect(jobs.some((j) => j.canonicalUrl.endsWith("/b/jobs/2"))).toBe(false);
  });
});

describe("POST /api/internal/ingest-batch", () => {
  async function loadRouteWithMockedRunner() {
    vi.resetModules();
    vi.doMock("@/lib/pipeline/runner", () => ({
      runIngestionPipeline: mockRunIngestionPipeline,
    }));
    return import("@/app/api/internal/ingest-batch/route");
  }

  it("fails closed when CRON_SECRET is unset or empty", async () => {
    vi.stubEnv("CRON_SECRET", "");
    const { POST } = await loadRouteWithMockedRunner();

    const req = new NextRequest("http://localhost/api/internal/ingest-batch", {
      method: "POST",
      headers: { authorization: "Bearer " },
    });

    const res = await POST(req);
    expect(res.status).toBe(500);
    expect(mockRunIngestionPipeline).not.toHaveBeenCalled();
  });

  it("returns 401 when Authorization header is missing or invalid", async () => {
    vi.stubEnv("CRON_SECRET", "super-secret-cron-token");
    const { POST } = await loadRouteWithMockedRunner();

    const missingRes = await POST(
      new NextRequest("http://localhost/api/internal/ingest-batch", {
        method: "POST",
      }),
    );
    expect(missingRes.status).toBe(401);

    const wrongRes = await POST(
      new NextRequest("http://localhost/api/internal/ingest-batch", {
        method: "POST",
        headers: { authorization: "Bearer wrong-token" },
      }),
    );
    expect(wrongRes.status).toBe(401);
    expect(mockRunIngestionPipeline).not.toHaveBeenCalled();
  });

  it("runs cron_api batch with sourceLimit 3 when bearer token matches CRON_SECRET", async () => {
    vi.stubEnv("CRON_SECRET", "super-secret-cron-token");
    mockRunIngestionPipeline.mockResolvedValue({
      runId: "run-99",
      trigger: "cron_api",
      sourcesChecked: 3,
      rawFetched: 12,
      preFiltered: 4,
      llmExtracted: 3,
      deduped: 1,
      newInserted: 2,
      updated: 0,
      expiredMarked: 0,
      errors: [],
    });

    const { POST } = await loadRouteWithMockedRunner();
    const req = new NextRequest("http://localhost/api/internal/ingest-batch", {
      method: "POST",
      headers: { authorization: "Bearer super-secret-cron-token" },
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(mockRunIngestionPipeline).toHaveBeenCalledWith({
      trigger: "cron_api",
      sourceLimit: 3,
    });
    const body = await res.json();
    expect(body).toMatchObject({
      runId: "run-99",
      trigger: "cron_api",
      sourcesChecked: 3,
    });
  });
});

describe("sources-seed", () => {
  it("validates seed-sources.json and performs idempotent upsert by name", async () => {
    const { loadSeedSources, seedSources } = await import(
      "../../../../scripts/sources-seed"
    );
    const entries = await loadSeedSources();
    const connectorTypes = new Set(entries.map((entry) => entry.connectorType));

    expect(entries.length).toBeGreaterThanOrEqual(7);
    expect(connectorTypes).toEqual(
      new Set([
        "ashby",
        "greenhouse",
        "himalayas",
        "jsearch",
        "lever",
        "remoteok",
        "weworkremotely",
        "jobicy",
        "rss",
        "serpapi",
      ]),
    );

    const rows: Array<{
      id: string;
      name: string;
      connectorType: string;
      priorityTier: number;
      config: Record<string, unknown>;
      isActive: boolean;
    }> = [];

    // Build a tiny Drizzle-compatible stub matching eq(sources.name, entry.name)
    let idSeq = 1;
    const extractEqName = (condition: unknown): string | undefined => {
      const seen = new Set<unknown>();
      const walk = (node: unknown): string | undefined => {
        if (!node || typeof node !== "object" || seen.has(node)) return undefined;
        seen.add(node);
        const rec = node as Record<string, unknown>;
        if (typeof rec.value === "string") return rec.value;
        if (Array.isArray(node)) {
          for (const item of node) {
            const found = walk(item);
            if (found !== undefined) return found;
          }
          return undefined;
        }
        for (const [k, v] of Object.entries(rec)) {
          if (k === "table" || k === "schema") continue;
          const found = walk(v);
          if (found !== undefined) return found;
        }
        return undefined;
      };
      return walk(condition);
    };

    const dbStub = {
      select: () => ({
        from: () => ({
          where: (condition: unknown) => ({
            limit: async () => {
              const target = extractEqName(condition);
              const found = rows.find((r) => r.name === target || r.id === target);
              return found ? [{ id: found.id }] : [];
            },
          }),
        }),
      }),
      insert: () => ({
        values: async (val: {
          name: string;
          connectorType: string;
          priorityTier: number;
          config: Record<string, unknown>;
          isActive: boolean;
        }) => {
          rows.push({ id: `src-${idSeq++}`, ...val });
        },
      }),
      update: () => ({
        set: (patch: {
          connectorType: string;
          priorityTier: number;
          config: Record<string, unknown>;
        }) => ({
          where: async (condition: unknown) => {
            const targetId = extractEqName(condition);
            const row = rows.find((r) => r.id === targetId);
            if (row) {
              Object.assign(row, patch);
            }
          },
        }),
      }),
    };

    const first = await seedSources(dbStub as never, entries);
    expect(first).toEqual({
      total: entries.length,
      inserted: entries.length,
      updated: 0,
    });
    expect(rows).toHaveLength(entries.length);

    // Simulate runtime circuit breaker on one source; re-seeding must not reset isActive
    rows[0].isActive = false;

    const second = await seedSources(dbStub as never, entries);
    expect(second).toEqual({
      total: entries.length,
      inserted: 0,
      updated: entries.length,
    });
    expect(rows).toHaveLength(entries.length);
    expect(rows[0].isActive).toBe(false);
  });

  it("paces consecutive extraction calls across concurrency when minExtractionIntervalMs is set", async () => {
    vi.useFakeTimers();
    try {
      const { store } = createInMemoryStore({
        sources: [makeSource({ id: "src-1", priorityTier: 1 })],
      });
      const callTimestamps: number[] = [];
      const extractJob = vi.fn(async (listing: RawJobListing) => {
        callTimestamps.push(Date.now());
        return makeExtracted({
          summary: `Extracted ${listing.title}`,
        });
      });

      const runPromise = runIngestionPipeline({
        trigger: "cli",
        store,
        concurrency: 4,
        minExtractionIntervalMs: 1_000,
        extractJob,
        getConnectorFn: () => ({
          type: "greenhouse",
          async fetchListings() {
            return [
              {
                title: "Video Editor 1",
                companyName: "Acme Studios",
                applyUrl: "https://boards.greenhouse.io/acme/jobs/1",
                locationRaw: "Remote",
                descriptionText: "Video editing with Runway Gen-3.",
              },
              {
                title: "Video Editor 2",
                companyName: "Acme Studios",
                applyUrl: "https://boards.greenhouse.io/acme/jobs/2",
                locationRaw: "Remote",
                descriptionText: "Video editing with Runway Gen-3.",
              },
              {
                title: "Video Editor 3",
                companyName: "Acme Studios",
                applyUrl: "https://boards.greenhouse.io/acme/jobs/3",
                locationRaw: "Remote",
                descriptionText: "Video editing with Runway Gen-3.",
              },
            ];
          },
        }),
      });

      await vi.advanceTimersByTimeAsync(2_500);
      const summary = await runPromise;

      expect(summary.newInserted).toBe(3);
      expect(callTimestamps).toHaveLength(3);
      expect(callTimestamps[1] - callTimestamps[0]).toBeGreaterThanOrEqual(1_000);
      expect(callTimestamps[2] - callTimestamps[1]).toBeGreaterThanOrEqual(1_000);
    } finally {
      vi.useRealTimers();
    }
  });
});
