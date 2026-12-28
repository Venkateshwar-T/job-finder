import {
  and,
  arrayContains,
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

export type PostedWithin = "24h" | "3d" | "7d" | "14d" | "30d";
export type PublicJobSort = "relevant" | "fresh" | "salary";
export type RegionFilter = "india" | "usa" | "uk" | "japan" | "global_remote";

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
  region?: RegionFilter;
  hasSalary?: boolean;
  postedWithin?: PostedWithin;
  sort?: PublicJobSort;
  limit?: number;
  cursor?: string;
}

export interface PublicJobsPage {
  jobs: PublicJobSummary[];
  nextCursor: string | null;
  totalCount?: number;
}

export interface FacetCount {
  value: string;
  count: number;
}

export interface RegionMetaCounts {
  totalActive: number;
  roleCategories: Record<string, number>;
}

export interface PublicMeta {
  totalActive: number;
  hiddenAiCount: number;
  indiaCount: number;
  regionCounts?: {
    india: RegionMetaCounts;
    global_remote: RegionMetaCounts;
    usa?: RegionMetaCounts;
    uk?: RegionMetaCounts;
    japan?: RegionMetaCounts;
  };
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
  "14d": 14 * 24 * 60 * 60 * 1000,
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

const INDIA_LOCATION_PG_REGEX =
  "\\m(india|bengaluru|bangalore|mumbai|delhi|ncr|gurugram|gurgaon|noida|hyderabad|pune|chennai|kolkata|ahmedabad|jaipur|kochi|chandigarh|indore)\\M";

const USA_LOCATION_PG_REGEX =
  "\\m(usa|u\\.s\\.|united states|us remote|new york|nyc|san francisco|los angeles|austin|seattle|chicago|boston|miami|california|texas|florida|est|pst|cst|mst)\\M";

const UK_LOCATION_PG_REGEX =
  "\\m(uk|u\\.k\\.|united kingdom|london|manchester|bristol|edinburgh|england|scotland|great britain|gbp|bst|gmt)\\M";

const JAPAN_LOCATION_PG_REGEX =
  "\\m(japan|tokyo|osaka|kyoto|yokohama|fukuoka|shibuya|jp|jpy|jst)\\M";

const GLOBAL_REMOTE_PG_REGEX = "\\m(worldwide|anywhere|global)\\M";

const SEARCH_OPERATOR_REGEX = /["']|(?:^|\s)OR(?:\s|$)|(?:^|\s)-\S/i;

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

function buildPrefixTsQuery(query: string): string | null {
  const tokens = query.match(/[a-zA-Z0-9]+/g);
  if (!tokens || tokens.length === 0) {
    return null;
  }
  return tokens
    .slice(0, 8)
    .map((token) => `${token.toLowerCase()}:*`)
    .join(" & ");
}

interface SearchPlan {
  raw: string;
  hasOperators: boolean;
  prefixTsQuery: string | null;
  likePattern: string | null;
  useFuzzy: boolean;
}

function buildSearchPlan(rawQuery?: string): SearchPlan | null {
  const trimmed = rawQuery?.trim();
  if (!trimmed) {
    return null;
  }

  const hasOperators = SEARCH_OPERATOR_REGEX.test(trimmed);
  if (hasOperators) {
    return {
      raw: trimmed,
      hasOperators: true,
      prefixTsQuery: null,
      likePattern: null,
      useFuzzy: false,
    };
  }

  return {
    raw: trimmed,
    hasOperators: false,
    prefixTsQuery: buildPrefixTsQuery(trimmed),
    likePattern: `%${escapeLikePattern(trimmed)}%`,
    useFuzzy: trimmed.length >= 4,
  };
}

function buildSearchCondition(plan: SearchPlan): SQL {
  const ftsExact = sql`${jobs.searchVector} @@ websearch_to_tsquery('english', ${plan.raw})`;
  if (plan.hasOperators) {
    return ftsExact;
  }

  const branches: SQL[] = [ftsExact];

  if (plan.prefixTsQuery) {
    branches.push(
      sql`${jobs.searchVector} @@ to_tsquery('english', ${plan.prefixTsQuery})`,
    );
  }

  if (plan.likePattern) {
    branches.push(
      sql`${jobs.title} ilike ${plan.likePattern} escape '\\'`,
      sql`${jobs.companyName} ilike ${plan.likePattern} escape '\\'`,
      sql`coalesce(${jobs.locationRaw}, '') ilike ${plan.likePattern} escape '\\'`,
      sql`array_to_string(${jobs.aiTools}, ' ') ilike ${plan.likePattern} escape '\\'`,
    );
  }

  if (plan.useFuzzy) {
    branches.push(
      sql`word_similarity(${plan.raw}, ${jobs.title}) >= 0.48`,
      sql`word_similarity(${plan.raw}, ${jobs.companyName}) >= 0.55`,
      sql`word_similarity(${plan.raw}, array_to_string(${jobs.aiTools}, ' ')) >= 0.55`,
    );
  }

  return or(...branches)!;
}

function buildSearchTierOrderBy(plan: SearchPlan): SQL[] {
  if (plan.hasOperators) {
    return [];
  }

  const whenPrefix = plan.prefixTsQuery
    ? sql`when ${jobs.searchVector} @@ to_tsquery('english', ${plan.prefixTsQuery}) then 1`
    : sql``;
  const whenSubstring = plan.likePattern
    ? sql`when ${jobs.title} ilike ${plan.likePattern} escape '\\'
        or ${jobs.companyName} ilike ${plan.likePattern} escape '\\'
        or coalesce(${jobs.locationRaw}, '') ilike ${plan.likePattern} escape '\\'
        or array_to_string(${jobs.aiTools}, ' ') ilike ${plan.likePattern} escape '\\'
      then 2`
    : sql``;

  const tierExpr = sql`case
    when ${jobs.searchVector} @@ websearch_to_tsquery('english', ${plan.raw}) then 0
    ${whenPrefix}
    ${whenSubstring}
    else 3
  end asc`;

  if (!plan.useFuzzy) {
    return [tierExpr];
  }

  return [
    tierExpr,
    sql`case
      when ${jobs.searchVector} @@ websearch_to_tsquery('english', ${plan.raw}) then 1.0
      ${plan.prefixTsQuery ? sql`when ${jobs.searchVector} @@ to_tsquery('english', ${plan.prefixTsQuery}) then 1.0` : sql``}
      ${plan.likePattern ? sql`when ${jobs.title} ilike ${plan.likePattern} escape '\\' or ${jobs.companyName} ilike ${plan.likePattern} escape '\\' or coalesce(${jobs.locationRaw}, '') ilike ${plan.likePattern} escape '\\' or array_to_string(${jobs.aiTools}, ' ') ilike ${plan.likePattern} escape '\\' then 1.0` : sql``}
      else greatest(
        word_similarity(${plan.raw}, ${jobs.title}),
        word_similarity(${plan.raw}, ${jobs.companyName}),
        word_similarity(${plan.raw}, array_to_string(${jobs.aiTools}, ' '))
      )
    end desc`,
  ];
}

export function buildJobFilterConditions(
  params: PublicJobsQueryParams,
  now: Date = new Date(),
): SQL[] {
  const conditions: SQL[] = [eq(jobs.isActive, true)];

  const searchPlan = buildSearchPlan(params.q);
  if (searchPlan) {
    conditions.push(buildSearchCondition(searchPlan));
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

  if (params.region === "india") {
    const indiaCondition = or(
      sql`${jobs.regionTags} && ARRAY['India', 'india']::text[]`,
      sql`${jobs.locationRaw} ~* ${INDIA_LOCATION_PG_REGEX}`,
    );
    if (indiaCondition) {
      conditions.push(indiaCondition);
    }
  } else if (params.region === "usa") {
    const usaCondition = or(
      sql`${jobs.regionTags} && ARRAY['US', 'USA', 'us', 'usa', 'United States']::text[]`,
      sql`${jobs.locationRaw} ~* ${USA_LOCATION_PG_REGEX}`,
    );
    if (usaCondition) {
      conditions.push(usaCondition);
    }
  } else if (params.region === "uk") {
    const ukCondition = or(
      sql`${jobs.regionTags} && ARRAY['UK', 'uk', 'United Kingdom']::text[]`,
      sql`${jobs.locationRaw} ~* ${UK_LOCATION_PG_REGEX}`,
    );
    if (ukCondition) {
      conditions.push(ukCondition);
    }
  } else if (params.region === "japan") {
    const japanCondition = or(
      sql`${jobs.regionTags} && ARRAY['Japan', 'japan', 'JP', 'jp']::text[]`,
      sql`${jobs.locationRaw} ~* ${JAPAN_LOCATION_PG_REGEX}`,
    );
    if (japanCondition) {
      conditions.push(japanCondition);
    }
  } else if (params.region === "global_remote") {
    const globalCondition = and(
      eq(jobs.workMode, "remote"),
      or(
        sql`${jobs.regionTags} && ARRAY['Global Remote', 'Worldwide', 'global']::text[]`,
        sql`${jobs.locationRaw} ~* ${GLOBAL_REMOTE_PG_REGEX}`,
      ),
    );
    if (globalCondition) {
      conditions.push(globalCondition);
    }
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

export function buildJobOrderBy(
  sort: PublicJobSort = "fresh",
  rawQuery?: string,
): SQL[] {
  const searchPlan = buildSearchPlan(rawQuery);
  const searchOrder = searchPlan ? buildSearchTierOrderBy(searchPlan) : [];

  switch (sort) {
    case "salary":
      return [
        ...searchOrder,
        sql`${jobs.salaryMax} desc nulls last`,
        sql`coalesce(${jobs.postedAt}, ${jobs.firstSeenAt}) desc`,
        desc(jobs.rankScore),
        desc(jobs.id),
      ];
    case "relevant":
      return [
        ...searchOrder,
        desc(jobs.rankScore),
        sql`coalesce(${jobs.postedAt}, ${jobs.firstSeenAt}) desc`,
        desc(jobs.id),
      ];
    case "fresh":
    default:
      return [
        ...searchOrder,
        sql`coalesce(${jobs.postedAt}, ${jobs.firstSeenAt}) desc`,
        desc(jobs.rankScore),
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
  const whereClause = and(...conditions);
  const orderByClauses = buildJobOrderBy(params.sort, params.q);

  const rowsPromise = db
    .select(PUBLIC_JOB_SUMMARY_COLUMNS)
    .from(jobs)
    .where(whereClause)
    .orderBy(...orderByClauses)
    .limit(limit + 1)
    .offset(offset);

  // Only count on page 1 so infinite-scroll cursor requests stay minimal.
  const countPromise =
    offset === 0
      ? db
          .select({ cnt: sql<number>`count(*)::int` })
          .from(jobs)
          .where(whereClause)
      : Promise.resolve(null);

  const [rows, countRows] = await Promise.all([rowsPromise, countPromise]);

  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const totalCount =
    countRows && countRows.length > 0 ? Number(countRows[0].cnt) : undefined;

  return {
    jobs: pageRows.map(toPublicJobSummary),
    nextCursor: hasMore ? encodeCursor(offset + limit) : null,
    ...(totalCount !== undefined ? { totalCount } : {}),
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

interface MetaGroupingRow extends Record<string, unknown> {
  role_category: string | null;
  work_mode: string | null;
  employment_type: string | null;
  cnt: number;
  hidden_ai_cnt: number;
  india_cnt: number;
  usa_cnt: number;
  uk_cnt: number;
  japan_cnt: number;
  global_remote_cnt: number;
}

export async function getPublicMeta(db: Database = getDb()): Promise<PublicMeta> {
  const [facetResult, topToolRows] = await Promise.all([
    db.execute<MetaGroupingRow>(sql`
      SELECT
        ${jobs.roleCategory} AS role_category,
        ${jobs.workMode} AS work_mode,
        ${jobs.employmentType} AS employment_type,
        count(*)::int AS cnt,
        count(*) FILTER (WHERE ${jobs.aiMentionSource} = 'description_only')::int AS hidden_ai_cnt,
        count(*) FILTER (
          WHERE ${jobs.regionTags} && ARRAY['India', 'india']::text[]
             OR ${jobs.locationRaw} ~* ${INDIA_LOCATION_PG_REGEX}
        )::int AS india_cnt,
        count(*) FILTER (
          WHERE ${jobs.regionTags} && ARRAY['US', 'USA', 'us', 'usa', 'United States']::text[]
             OR ${jobs.locationRaw} ~* ${USA_LOCATION_PG_REGEX}
        )::int AS usa_cnt,
        count(*) FILTER (
          WHERE ${jobs.regionTags} && ARRAY['UK', 'uk', 'United Kingdom']::text[]
             OR ${jobs.locationRaw} ~* ${UK_LOCATION_PG_REGEX}
        )::int AS uk_cnt,
        count(*) FILTER (
          WHERE ${jobs.regionTags} && ARRAY['Japan', 'japan', 'JP', 'jp']::text[]
             OR ${jobs.locationRaw} ~* ${JAPAN_LOCATION_PG_REGEX}
        )::int AS japan_cnt,
        count(*) FILTER (
          WHERE ${jobs.workMode} = 'remote'
            AND (
              ${jobs.regionTags} && ARRAY['Global Remote', 'Worldwide', 'global']::text[]
              OR ${jobs.locationRaw} ~* ${GLOBAL_REMOTE_PG_REGEX}
            )
        )::int AS global_remote_cnt
      FROM ${jobs}
      WHERE ${jobs.isActive} = true
      GROUP BY GROUPING SETS (
        (),
        (${jobs.roleCategory}),
        (${jobs.workMode}),
        (${jobs.employmentType})
      )
    `),
    db.execute<{ value: string; count: number }>(sql`
      SELECT tool AS value, count(*)::int AS count
      FROM ${jobs}, unnest(${jobs.aiTools}) AS tool
      WHERE ${jobs.isActive} = true
      GROUP BY tool
      ORDER BY count DESC, tool ASC
      LIMIT 20
    `),
  ]);

  let totalActive = 0;
  let hiddenAiCount = 0;
  let indiaCount = 0;
  let usaCount = 0;
  let ukCount = 0;
  let japanCount = 0;
  let globalRemoteCount = 0;
  const roleCategories: Record<string, number> = {};
  const indiaRoleCategories: Record<string, number> = {};
  const usaRoleCategories: Record<string, number> = {};
  const ukRoleCategories: Record<string, number> = {};
  const japanRoleCategories: Record<string, number> = {};
  const globalRemoteRoleCategories: Record<string, number> = {};
  const workModes: Record<string, number> = {};
  const employmentTypes: Record<string, number> = {};

  for (const row of facetResult.rows) {
    const cnt = Number(row.cnt ?? 0);
    if (
      row.role_category === null &&
      row.work_mode === null &&
      row.employment_type === null
    ) {
      totalActive = cnt;
      hiddenAiCount = Number(row.hidden_ai_cnt ?? 0);
      indiaCount = Number(row.india_cnt ?? 0);
      usaCount = Number(row.usa_cnt ?? 0);
      ukCount = Number(row.uk_cnt ?? 0);
      japanCount = Number(row.japan_cnt ?? 0);
      globalRemoteCount = Number(row.global_remote_cnt ?? 0);
    } else if (row.role_category !== null) {
      roleCategories[row.role_category] = cnt;
      const indiaCatCount = Number(row.india_cnt ?? 0);
      if (indiaCatCount > 0) {
        indiaRoleCategories[row.role_category] = indiaCatCount;
      }
      const usaCatCount = Number(row.usa_cnt ?? 0);
      if (usaCatCount > 0) {
        usaRoleCategories[row.role_category] = usaCatCount;
      }
      const ukCatCount = Number(row.uk_cnt ?? 0);
      if (ukCatCount > 0) {
        ukRoleCategories[row.role_category] = ukCatCount;
      }
      const japanCatCount = Number(row.japan_cnt ?? 0);
      if (japanCatCount > 0) {
        japanRoleCategories[row.role_category] = japanCatCount;
      }
      const globalCatCount = Number(row.global_remote_cnt ?? 0);
      if (globalCatCount > 0) {
        globalRemoteRoleCategories[row.role_category] = globalCatCount;
      }
    } else if (row.work_mode !== null) {
      workModes[row.work_mode] = cnt;
    } else if (row.employment_type !== null) {
      employmentTypes[row.employment_type] = cnt;
    }
  }

  return {
    totalActive,
    hiddenAiCount,
    indiaCount,
    regionCounts: {
      india: {
        totalActive: indiaCount,
        roleCategories: indiaRoleCategories,
      },
      usa: {
        totalActive: usaCount,
        roleCategories: usaRoleCategories,
      },
      uk: {
        totalActive: ukCount,
        roleCategories: ukRoleCategories,
      },
      japan: {
        totalActive: japanCount,
        roleCategories: japanRoleCategories,
      },
      global_remote: {
        totalActive: globalRemoteCount,
        roleCategories: globalRemoteRoleCategories,
      },
    },
    roleCategories,
    workModes,
    employmentTypes,
    topAiTools: topToolRows.rows.map((row) => ({
      value: row.value,
      count: Number(row.count),
    })),
  };
}
