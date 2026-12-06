import {
  and,
  arrayContains,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  ne,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { getDb, type Database } from "./index";
import { normalizeAiToolName } from "@/lib/pipeline/ai-tools";
import {
  jobs,
  type AiMentionSource,
  type EmploymentType,
  type ExperienceLevel,
  type JobRow,
  type RoleCategory,
  type SalaryPeriod,
  type WorkMode,
} from "./schema";

export type PostedWithin = "24h" | "3d" | "7d" | "30d";
export type PublicJobSort = "relevant" | "fresh" | "salary";

export interface PublicSalary {
  min: number | null;
  max: number | null;
  currency: string | null;
  period: SalaryPeriod | null;
}

export interface PublicJobSummary {
  id: string;
  title: string;
  companyName: string;
  companyWebsite: string | null;
  companyLogoUrl: string | null;
  location: string | null;
  workMode: WorkMode;
  regionTags: string[];
  employmentType: EmploymentType;
  roleCategory: RoleCategory;
  aiTools: string[];
  aiMentionSource: AiMentionSource;
  experienceLevel: ExperienceLevel;
  salary: PublicSalary | null;
  requirements: string[];
  summary: string;
  applyUrl: string;
  postedAt: Date | null;
  firstSeenAt: Date;
  rankScore: number;
}

export interface PublicJobDetail extends PublicJobSummary {
  descriptionText: string;
}

export interface PublicJobsQueryParams {
  q?: string;
  category?: string | string[];
  employmentType?: string | string[];
  workMode?: string | string[];
  experienceLevel?: string | string[];
  aiOnly?: boolean;
  hiddenAiOnly?: boolean;
  aiTool?: string;
  hasSalary?: boolean;
  postedWithin?: PostedWithin;
  sort?: PublicJobSort;
  limit?: number;
  cursor?: string;
}

export interface PublicJobsPage {
  jobs: PublicJobSummary[];
  nextCursor: string | null;
}

export interface FacetCount {
  value: string;
  count: number;
}

export interface PublicMeta {
  totalActive: number;
  hiddenAiCount: number;
  roleCategories: Record<string, number>;
  workModes: Record<string, number>;
  employmentTypes: Record<string, number>;
  topAiTools: FacetCount[];
}

export type PublicJobSummaryRow = Omit<
  Pick<
    JobRow,
    | "id"
    | "canonicalUrl"
    | "title"
    | "companyName"
    | "companyWebsite"
    | "companyLogoUrl"
    | "locationRaw"
    | "workMode"
    | "regionTags"
    | "employmentType"
    | "roleCategory"
    | "aiTools"
    | "aiMentionSource"
    | "experienceLevel"
    | "salaryMin"
    | "salaryMax"
    | "salaryCurrency"
    | "salaryPeriod"
    | "requirements"
    | "summary"
    | "postedAt"
    | "firstSeenAt"
    | "rankScore"
  >,
  | "workMode"
  | "employmentType"
  | "roleCategory"
  | "aiMentionSource"
  | "experienceLevel"
  | "salaryPeriod"
> & {
  workMode: string;
  employmentType: string;
  roleCategory: string;
  aiMentionSource: string;
  experienceLevel: string;
  salaryPeriod: string | null;
};

export type PublicJobDetailRow = PublicJobSummaryRow & Pick<JobRow, "descriptionText">;

const PUBLIC_JOB_SUMMARY_COLUMNS = {
  id: jobs.id,
  canonicalUrl: jobs.canonicalUrl,
  title: jobs.title,
  companyName: jobs.companyName,
  companyWebsite: jobs.companyWebsite,
  companyLogoUrl: jobs.companyLogoUrl,
  locationRaw: jobs.locationRaw,
  workMode: jobs.workMode,
  regionTags: jobs.regionTags,
  employmentType: jobs.employmentType,
  roleCategory: jobs.roleCategory,
  aiTools: jobs.aiTools,
  aiMentionSource: jobs.aiMentionSource,
  experienceLevel: jobs.experienceLevel,
  salaryMin: jobs.salaryMin,
  salaryMax: jobs.salaryMax,
  salaryCurrency: jobs.salaryCurrency,
  salaryPeriod: jobs.salaryPeriod,
  requirements: jobs.requirements,
  summary: jobs.summary,
  postedAt: jobs.postedAt,
  firstSeenAt: jobs.firstSeenAt,
  rankScore: jobs.rankScore,
} as const;

const PUBLIC_JOB_DETAIL_COLUMNS = {
  ...PUBLIC_JOB_SUMMARY_COLUMNS,
  descriptionText: jobs.descriptionText,
} as const;

const POSTED_WITHIN_MS: Record<PostedWithin, number> = {
  "24h": 24 * 60 * 60 * 1000,
  "3d": 3 * 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
  "30d": 30 * 24 * 60 * 60 * 1000,
};

export const DEFAULT_PAGE_LIMIT = 20;
export const MAX_PAGE_LIMIT = 50;
export const MAX_CURSOR_OFFSET = 100_000;

export function toPublicJobSummary(row: PublicJobSummaryRow): PublicJobSummary {
  const hasSalary = row.salaryMin !== null || row.salaryMax !== null;

  return {
    id: row.id,
    title: row.title,
    companyName: row.companyName,
    companyWebsite: row.companyWebsite,
    companyLogoUrl: row.companyLogoUrl,
    location: row.locationRaw,
    workMode: row.workMode as WorkMode,
    regionTags: [...row.regionTags],
    employmentType: row.employmentType as EmploymentType,
    roleCategory: row.roleCategory as RoleCategory,
    aiTools: [...row.aiTools],
    aiMentionSource: row.aiMentionSource as AiMentionSource,
    experienceLevel: row.experienceLevel as ExperienceLevel,
    salary: hasSalary
      ? {
          min: row.salaryMin,
          max: row.salaryMax,
          currency: row.salaryCurrency,
          period: row.salaryPeriod as SalaryPeriod | null,
        }
      : null,
    requirements: [...row.requirements],
    summary: row.summary,
    applyUrl: row.canonicalUrl,
    postedAt: row.postedAt,
    firstSeenAt: row.firstSeenAt,
    rankScore: row.rankScore,
  };
}

export function toPublicJobDetail(row: PublicJobDetailRow): PublicJobDetail {
  return {
    ...toPublicJobSummary(row),
    descriptionText: row.descriptionText,
  };
}

function normalizeMultiValue(input: string | string[] | undefined): string[] {
  if (!input) return [];
  const rawList = Array.isArray(input) ? input : input.split(",");
  return rawList.map((item) => item.trim()).filter((item) => item.length > 0);
}

export function clampLimit(limit?: number): number {
  if (limit === undefined || !Number.isFinite(limit)) {
    return DEFAULT_PAGE_LIMIT;
  }
  const intLimit = Math.trunc(limit);
  return Math.min(MAX_PAGE_LIMIT, Math.max(1, intLimit));
}

export function encodeCursor(offset: number): string {
  const safeOffset = Number.isFinite(offset) && offset >= 0 ? Math.trunc(offset) : 0;
  return Buffer.from(JSON.stringify({ offset: safeOffset }), "utf8").toString("base64url");
}

export function decodeCursor(cursor?: string): number {
  if (!cursor) return 0;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as {
      offset?: unknown;
    };
    if (
      typeof parsed.offset === "number" &&
      Number.isInteger(parsed.offset) &&
      parsed.offset >= 0 &&
      parsed.offset <= MAX_CURSOR_OFFSET
    ) {
      return parsed.offset;
    }
    return 0;
  } catch {
    return 0;
  }
}

export function buildJobFilterConditions(
  params: PublicJobsQueryParams,
  now: Date = new Date(),
): SQL[] {
  const conditions: SQL[] = [eq(jobs.isActive, true)];

  const searchQuery = params.q?.trim();
  if (searchQuery) {
    conditions.push(
      sql`${jobs.searchVector} @@ websearch_to_tsquery('english', ${searchQuery})`,
    );
  }

  const categories = normalizeMultiValue(params.category) as RoleCategory[];
  if (categories.length > 0) {
    conditions.push(inArray(jobs.roleCategory, categories));
  }

  const workModes = normalizeMultiValue(params.workMode) as WorkMode[];
  if (workModes.length > 0) {
    conditions.push(inArray(jobs.workMode, workModes));
  }

  const employmentTypes = normalizeMultiValue(params.employmentType) as EmploymentType[];
  if (employmentTypes.length > 0) {
    conditions.push(inArray(jobs.employmentType, employmentTypes));
  }

  const experienceLevels = normalizeMultiValue(params.experienceLevel) as ExperienceLevel[];
  if (experienceLevels.length > 0) {
    conditions.push(inArray(jobs.experienceLevel, experienceLevels));
  }

  if (params.aiOnly === true) {
    const aiCondition = or(
      ne(jobs.aiMentionSource, "none"),
      sql`coalesce(array_length(${jobs.aiTools}, 1), 0) > 0`,
    );
    if (aiCondition) {
      conditions.push(aiCondition);
    }
  }

  if (params.hiddenAiOnly === true) {
    conditions.push(eq(jobs.aiMentionSource, "description_only"));
  }

  const aiTool = params.aiTool ? normalizeAiToolName(params.aiTool) : null;
  if (aiTool) {
    conditions.push(arrayContains(jobs.aiTools, [aiTool]));
  }

  if (params.hasSalary === true) {
    const salaryCondition = or(isNotNull(jobs.salaryMin), isNotNull(jobs.salaryMax));
    if (salaryCondition) {
      conditions.push(salaryCondition);
    }
  }

  if (params.postedWithin) {
    const windowMs = POSTED_WITHIN_MS[params.postedWithin];
    if (windowMs !== undefined) {
      const cutoff = new Date(now.getTime() - windowMs);
      conditions.push(
        sql`coalesce(${jobs.postedAt}, ${jobs.firstSeenAt}) >= ${cutoff}`,
      );
    }
  }

  return conditions;
}

export function buildJobOrderBy(sort: PublicJobSort = "relevant"): SQL[] {
  switch (sort) {
    case "fresh":
      return [
        sql`coalesce(${jobs.postedAt}, ${jobs.firstSeenAt}) desc`,
        desc(jobs.rankScore),
        desc(jobs.id),
      ];
    case "salary":
      return [
        sql`${jobs.salaryMax} desc nulls last`,
        desc(jobs.rankScore),
        desc(jobs.id),
      ];
    case "relevant":
    default:
      return [
        desc(jobs.rankScore),
        sql`coalesce(${jobs.postedAt}, ${jobs.firstSeenAt}) desc`,
        desc(jobs.id),
      ];
  }
}

export async function queryPublicJobs(
  params: PublicJobsQueryParams = {},
  db: Database = getDb(),
): Promise<PublicJobsPage> {
  const limit = clampLimit(params.limit);
  const offset = decodeCursor(params.cursor);
  const conditions = buildJobFilterConditions(params);
  const orderByClauses = buildJobOrderBy(params.sort);

  const rows = await db
    .select(PUBLIC_JOB_SUMMARY_COLUMNS)
    .from(jobs)
    .where(and(...conditions))
    .orderBy(...orderByClauses)
    .limit(limit + 1)
    .offset(offset);

  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;

  return {
    jobs: pageRows.map(toPublicJobSummary),
    nextCursor: hasMore ? encodeCursor(offset + limit) : null,
  };
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getPublicJobById(
  id: string,
  db?: Database,
): Promise<PublicJobDetail | null> {
  if (!UUID_REGEX.test(id)) {
    return null;
  }

  const client = db ?? getDb();
  const rows = await client
    .select(PUBLIC_JOB_DETAIL_COLUMNS)
    .from(jobs)
    .where(and(eq(jobs.id, id), eq(jobs.isActive, true)))
    .limit(1);

  const row = rows[0];
  return row ? toPublicJobDetail(row) : null;
}

export async function getPublicMeta(db: Database = getDb()): Promise<PublicMeta> {
  const activeOnly = eq(jobs.isActive, true);

  const [totalsRows, categoryRows, workModeRows, employmentTypeRows, topToolRows] =
    await Promise.all([
      db
        .select({
          totalActive: count(),
          hiddenAiCount: sql<number>`count(*) filter (where ${jobs.aiMentionSource} = 'description_only')::int`,
        })
        .from(jobs)
        .where(activeOnly),
      db
        .select({
          value: jobs.roleCategory,
          count: count(),
        })
        .from(jobs)
        .where(activeOnly)
        .groupBy(jobs.roleCategory),
      db
        .select({
          value: jobs.workMode,
          count: count(),
        })
        .from(jobs)
        .where(activeOnly)
        .groupBy(jobs.workMode),
      db
        .select({
          value: jobs.employmentType,
          count: count(),
        })
        .from(jobs)
        .where(activeOnly)
        .groupBy(jobs.employmentType),
      db.execute<{ value: string; count: number }>(sql`
        select tool as value, count(*)::int as count
        from ${jobs}, unnest(${jobs.aiTools}) as tool
        where ${jobs.isActive} = true
        group by tool
        order by count desc, tool asc
        limit 20
      `),
    ]);

  const toCountMap = (rows: Array<{ value: string; count: number }>): Record<string, number> => {
    const map: Record<string, number> = {};
    for (const row of rows) {
      map[row.value] = Number(row.count);
    }
    return map;
  };

  const totals = totalsRows[0];

  return {
    totalActive: Number(totals?.totalActive ?? 0),
    hiddenAiCount: Number(totals?.hiddenAiCount ?? 0),
    roleCategories: toCountMap(categoryRows),
    workModes: toCountMap(workModeRows),
    employmentTypes: toCountMap(employmentTypeRows),
    topAiTools: topToolRows.rows.map((row) => ({
      value: row.value,
      count: Number(row.count),
    })),
  };
}
