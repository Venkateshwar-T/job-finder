import { afterEach, describe, expect, it } from "vitest";
import { and } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { getDb } from "../index";
import {
  buildJobFilterConditions,
  buildJobOrderBy,
  clampLimit,
  decodeCursor,
  encodeCursor,
  getPublicJobById,
  getPublicMeta,
  toPublicJobDetail,
  toPublicJobSummary,
} from "../queries";

const dialect = new PgDialect();

function compileConditions(params: Parameters<typeof buildJobFilterConditions>[0], now?: Date) {
  const conditions = buildJobFilterConditions(params, now);
  return dialect.sqlToQuery(and(...conditions)!);
}

describe("public job projections", () => {
  const baseRow = {
    id: "11111111-1111-1111-1111-111111111111",
    canonicalUrl: "https://boards.greenhouse.io/studio/jobs/42",
    fingerprint: "secret-fp",
    contentHash: "secret-hash",
    sourceId: "22222222-2222-2222-2222-222222222222",
    sourcePriority: 1,
    title: "Senior Video Editor",
    companyName: "Studio X",
    companyWebsite: "https://studiox.ai",
    companyLogoUrl: null,
    locationRaw: "Remote - Global",
    workMode: "remote",
    regionTags: ["global"],
    employmentType: "full_time",
    roleCategory: "video_editor",
    aiTools: ["Runway", "Kling"],
    aiMentionSource: "description_only",
    experienceLevel: "senior",
    salaryMin: 90000,
    salaryMax: 120000,
    salaryCurrency: "USD",
    salaryPeriod: "year",
    requirements: ["3+ years Premiere", "Experience with Runway Gen-3"],
    summary: "Edit short-form AI-assisted video.",
    descriptionText: "Full body text",
    relevanceScore: 92,
    freshnessScore: 100,
    rankScore: 96.4,
    postedAt: new Date("2026-12-06T12:00:00Z"),
    firstSeenAt: new Date("2026-12-06T12:05:00Z"),
    lastSeenAt: new Date("2026-12-06T12:05:00Z"),
    lastVerifiedAt: null,
    isActive: true,
  };

  it("strips internal sourceId, sourcePriority, fingerprint, and contentHash", () => {
    const summary = toPublicJobSummary(baseRow);
    expect(summary).not.toHaveProperty("sourceId");
    expect(summary).not.toHaveProperty("sourcePriority");
    expect(summary).not.toHaveProperty("fingerprint");
    expect(summary).not.toHaveProperty("contentHash");
    expect(summary).not.toHaveProperty("descriptionText");
    expect(summary).not.toHaveProperty("isActive");
    expect(summary).not.toHaveProperty("lastSeenAt");
    expect(summary).not.toHaveProperty("lastVerifiedAt");
    expect(summary.applyUrl).toBe(baseRow.canonicalUrl);
    expect(summary.location).toBe(baseRow.locationRaw);
    expect(summary.salary).toEqual({
      min: 90000,
      max: 120000,
      currency: "USD",
      period: "year",
    });

    const detail = toPublicJobDetail(baseRow);
    expect(detail.descriptionText).toBe("Full body text");
    expect(detail).not.toHaveProperty("sourceId");
    expect(detail).not.toHaveProperty("sourcePriority");
    expect(detail).not.toHaveProperty("fingerprint");
    expect(detail).not.toHaveProperty("contentHash");
  });

  it("returns salary as null when both salaryMin and salaryMax are null", () => {
    const summary = toPublicJobSummary({
      ...baseRow,
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: null,
      salaryPeriod: null,
    });
    expect(summary.salary).toBeNull();
  });
});

describe("lazy DB initialization", () => {
  const originalDbUrl = process.env.DATABASE_URL;

  afterEach(() => {
    if (originalDbUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDbUrl;
    }
  });

  it("throws a descriptive error only when getDb() is called without DATABASE_URL", () => {
    delete process.env.DATABASE_URL;
    expect(() => getDb()).toThrow(/DATABASE_URL/);
  });
});

describe("buildJobFilterConditions", () => {
  it("always enforces is_active = true even with empty filters", () => {
    const compiled = compileConditions({});
    expect(compiled.sql).toContain('"jobs"."is_active" = $1');
    expect(compiled.params).toContain(true);
  });

  it("handles aiOnly and hiddenAiOnly filters", () => {
    const aiOnlyCompiled = compileConditions({ aiOnly: true });
    expect(aiOnlyCompiled.sql).toContain('"jobs"."is_active" = $1');
    expect(aiOnlyCompiled.sql).toContain('"jobs"."ai_mention_source" <> $2');
    expect(aiOnlyCompiled.sql).toContain("array_length");
    expect(aiOnlyCompiled.params).toEqual([true, "none"]);

    const hiddenAiCompiled = compileConditions({ hiddenAiOnly: true });
    expect(hiddenAiCompiled.sql).toContain('"jobs"."ai_mention_source" = $2');
    expect(hiddenAiCompiled.params).toEqual([true, "description_only"]);

    const aiFalseCompiled = compileConditions({ aiOnly: false, hiddenAiOnly: false });
    expect(aiFalseCompiled.params).toEqual([true]);
  });

  it("handles hasSalary filter", () => {
    const compiled = compileConditions({ hasSalary: true });
    expect(compiled.sql).toContain('"jobs"."salary_min" is not null');
    expect(compiled.sql).toContain('"jobs"."salary_max" is not null');

    const offCompiled = compileConditions({ hasSalary: false });
    expect(offCompiled.params).toEqual([true]);
  });

  it("handles postedWithin filter across 24h, 3d, 7d, 14d, and 30d", () => {
    const now = new Date("2026-12-06T12:00:00.000Z");

    const h24 = compileConditions({ postedWithin: "24h" }, now);
    expect(h24.sql).toContain('coalesce("jobs"."posted_at", "jobs"."first_seen_at") >=');
    expect(h24.params).toContainEqual(new Date("2026-12-05T12:00:00.000Z"));

    const d3 = compileConditions({ postedWithin: "3d" }, now);
    expect(d3.params).toContainEqual(new Date("2026-12-03T12:00:00.000Z"));

    const d7 = compileConditions({ postedWithin: "7d" }, now);
    expect(d7.params).toContainEqual(new Date("2026-11-29T12:00:00.000Z"));

    const d14 = compileConditions({ postedWithin: "14d" }, now);
    expect(d14.params).toContainEqual(new Date("2026-11-22T12:00:00.000Z"));

    const d30 = compileConditions({ postedWithin: "30d" }, now);
    expect(d30.params).toContainEqual(new Date("2026-11-06T12:00:00.000Z"));
  });

  it("handles full-text search query q via websearch_to_tsquery and ignores blank q", () => {
    const withQ = compileConditions({ q: "  runway video editor  " });
    expect(withQ.sql).toContain("websearch_to_tsquery('english',");
    expect(withQ.sql).toContain('"jobs"."search_vector" @@');
    expect(withQ.params).toContain("runway video editor");

    const blankQ = compileConditions({ q: "   " });
    expect(blankQ.sql).not.toContain("websearch_to_tsquery");
    expect(blankQ.params).toEqual([true]);
  });

  it("handles category, workMode, employmentType, experienceLevel, and aiTool filters", () => {
    const compiled = compileConditions({
      category: ["ai_video_editor", "video_editor"],
      workMode: ["remote"],
      employmentType: ["full_time", "contract"],
      experienceLevel: ["mid", "senior"],
      aiTool: "Runway",
    });

    expect(compiled.sql).toContain('"jobs"."role_category" in ($2, $3)');
    expect(compiled.sql).toContain('"jobs"."work_mode" in ($4)');
    expect(compiled.sql).toContain('"jobs"."employment_type" in ($5, $6)');
    expect(compiled.sql).toContain('"jobs"."experience_level" in ($7, $8)');
    expect(compiled.sql).toContain('"jobs"."ai_tools" @>');
    expect(compiled.params).toContain('{"Runway"}');

    const csvCompiled = compileConditions({
      category: "ai_video_editor, video_editor",
    });
    expect(csvCompiled.params).toEqual([true, "ai_video_editor", "video_editor"]);
  });

  it("normalizes aiTool filter values canonically and case-insensitively", () => {
    const lowerRunway = compileConditions({ aiTool: "runway" });
    expect(lowerRunway.params).toContain('{"Runway"}');

    const aliasComfy = compileConditions({ aiTool: "comfy ui" });
    expect(aliasComfy.params).toContain('{"ComfyUI"}');

    const blankTool = compileConditions({ aiTool: "   " });
    expect(blankTool.sql).not.toContain("ai_tools");
  });

  it("handles region filter for india and global_remote", () => {
    const indiaCompiled = compileConditions({ region: "india" });
    expect(indiaCompiled.sql).toContain('"jobs"."region_tags" &&');
    expect(indiaCompiled.sql).toContain('"jobs"."location_raw" ~*');

    const globalCompiled = compileConditions({ region: "global_remote" });
    expect(globalCompiled.sql).toContain('"jobs"."work_mode" = $2');
    expect(globalCompiled.sql).toContain('"jobs"."region_tags" &&');
    expect(globalCompiled.params).toContain("remote");
  });
});

describe("buildJobOrderBy and pagination helpers", () => {
  it("builds orderBy clauses with fresh (latest first) as default alongside relevant and salary", () => {
    const defaultSql = buildJobOrderBy().map((expr) => dialect.sqlToQuery(expr).sql);
    expect(defaultSql[0]).toBe('coalesce("jobs"."posted_at", "jobs"."first_seen_at") desc');

    const relevantSql = buildJobOrderBy("relevant").map((expr) => dialect.sqlToQuery(expr).sql);
    expect(relevantSql[0]).toBe('"jobs"."rank_score" desc');

    const freshSql = buildJobOrderBy("fresh").map((expr) => dialect.sqlToQuery(expr).sql);
    expect(freshSql[0]).toBe('coalesce("jobs"."posted_at", "jobs"."first_seen_at") desc');

    const salarySql = buildJobOrderBy("salary").map((expr) => dialect.sqlToQuery(expr).sql);
    expect(salarySql[0]).toBe('"jobs"."salary_max" desc nulls last');
  });

  it("encodes/decodes cursor safely, bounds offset to 100_000, and clamps limit", () => {
    const token = encodeCursor(20);
    expect(decodeCursor(token)).toBe(20);
    expect(decodeCursor(encodeCursor(100_000))).toBe(100_000);
    expect(decodeCursor(encodeCursor(100_001))).toBe(0);
    expect(decodeCursor("eyJvZmZzZXQiOjFlMjV9")).toBe(0);
    expect(decodeCursor("not-valid-base64!")).toBe(0);
    expect(decodeCursor(undefined)).toBe(0);

    expect(clampLimit(undefined)).toBe(20);
    expect(clampLimit(100)).toBe(50);
    expect(clampLimit(0)).toBe(1);
    expect(clampLimit(15)).toBe(15);
  });
});

describe("getPublicJobById", () => {
  it("returns null for malformed non-UUID ids without hitting the database", async () => {
    const originalDbUrl = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      await expect(getPublicJobById("not-a-uuid")).resolves.toBeNull();
      await expect(getPublicJobById("")).resolves.toBeNull();
      await expect(getPublicJobById("11111111-1111-1111-1111-11111111111z")).resolves.toBeNull();
    } finally {
      if (originalDbUrl === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = originalDbUrl;
      }
    }
  });

  it("getPublicMeta aggregates counts and facets in 2 parallel SQL queries via GROUPING SETS", async () => {
    const executeMock = async (query: unknown) => {
      const rendered = dialect.sqlToQuery(query as Parameters<typeof dialect.sqlToQuery>[0]).sql;
      if (rendered.includes("GROUPING SETS")) {
        return {
          rows: [
            {
              role_category: null,
              work_mode: null,
              employment_type: null,
              cnt: 12,
              hidden_ai_cnt: 4,
              india_cnt: 5,
              global_remote_cnt: 6,
            },
            {
              role_category: "ai_video_editor",
              work_mode: null,
              employment_type: null,
              cnt: 7,
              hidden_ai_cnt: 0,
              india_cnt: 3,
              global_remote_cnt: 4,
            },
            {
              role_category: null,
              work_mode: "remote",
              employment_type: null,
              cnt: 9,
              hidden_ai_cnt: 0,
              india_cnt: 0,
              global_remote_cnt: 0,
            },
            {
              role_category: null,
              work_mode: null,
              employment_type: "full_time",
              cnt: 10,
              hidden_ai_cnt: 0,
              india_cnt: 0,
              global_remote_cnt: 0,
            },
          ],
        };
      }
      return {
        rows: [
          { value: "Runway", count: 8 },
          { value: "CapCut", count: 5 },
        ],
      };
    };

    const meta = await getPublicMeta({ execute: executeMock } as unknown as Parameters<
      typeof getPublicMeta
    >[0]);

    expect(meta).toEqual({
      totalActive: 12,
      hiddenAiCount: 4,
      indiaCount: 5,
      regionCounts: {
        india: {
          totalActive: 5,
          roleCategories: { ai_video_editor: 3 },
        },
        global_remote: {
          totalActive: 6,
          roleCategories: { ai_video_editor: 4 },
        },
      },
      roleCategories: { ai_video_editor: 7 },
      workModes: { remote: 9 },
      employmentTypes: { full_time: 10 },
      topAiTools: [
        { value: "Runway", count: 8 },
        { value: "CapCut", count: 5 },
      ],
    });
  });
});
