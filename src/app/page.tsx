import { cache } from "react";
import {
  getPublicMeta,
  queryPublicJobs,
  type PostedWithin,
  type PublicJobSummary,
  type PublicMeta,
  type PublicJobsQueryParams,
  type RegionFilter,
} from "@/db/queries";
import type {
  EmploymentType,
  ExperienceLevel,
  RoleCategory,
  WorkMode,
} from "@/db/schema";
import { JobBoardClient } from "@/components/JobBoardClient";
import {
  DEFAULT_FILTERS,
  type JobBoardFilters,
} from "@/components/job-formatters";

export const dynamic = "force-dynamic";

const EMPTY_META: PublicMeta = {
  totalActive: 0,
  hiddenAiCount: 0,
  indiaCount: 0,
  roleCategories: {},
  workModes: {},
  employmentTypes: {},
  topAiTools: [],
};

const VALID_CATEGORIES = new Set<RoleCategory>([
  "ai_video_editor",
  "video_editor",
  "social_media_manager",
  "photographer",
  "content_creator",
  "other_creative",
]);

const VALID_REGIONS = new Set<RegionFilter>(["india", "global_remote"]);

const VALID_WORK_MODES = new Set<WorkMode>(["remote", "hybrid", "onsite", "unknown"]);

const VALID_EMPLOYMENT_TYPES = new Set<EmploymentType>([
  "full_time",
  "part_time",
  "contract",
  "freelance",
  "unknown",
]);

const VALID_EXPERIENCE_LEVELS = new Set<ExperienceLevel>([
  "entry",
  "mid",
  "senior",
  "lead",
  "unknown",
]);

const VALID_POSTED_WITHIN = new Set<PostedWithin>(["24h", "3d", "7d", "14d", "30d"]);
const VALID_SORTS = new Set<JobBoardFilters["sort"]>(["fresh", "salary"]);

function getSingleParam(
  raw: Record<string, string | string[] | undefined>,
  key: string,
): string | undefined {
  const value = raw[key];
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

function parseInitialFilters(
  raw: Record<string, string | string[] | undefined>,
): JobBoardFilters {
  const q = getSingleParam(raw, "q")?.trim() ?? "";
  const rawCategory = getSingleParam(raw, "category");
  const rawRegion = getSingleParam(raw, "region");
  const rawWorkMode = getSingleParam(raw, "workMode");
  const rawEmployment = getSingleParam(raw, "employmentType");
  const rawExperience = getSingleParam(raw, "experienceLevel");
  const rawPostedWithin = getSingleParam(raw, "postedWithin");
  const rawSort = getSingleParam(raw, "sort");

  return {
    q,
    category:
      rawCategory && VALID_CATEGORIES.has(rawCategory as RoleCategory)
        ? (rawCategory as RoleCategory)
        : DEFAULT_FILTERS.category,
    region:
      rawRegion && VALID_REGIONS.has(rawRegion as RegionFilter)
        ? (rawRegion as RegionFilter)
        : DEFAULT_FILTERS.region,
    workMode:
      rawWorkMode && VALID_WORK_MODES.has(rawWorkMode as WorkMode)
        ? (rawWorkMode as WorkMode)
        : DEFAULT_FILTERS.workMode,
    employmentType:
      rawEmployment && VALID_EMPLOYMENT_TYPES.has(rawEmployment as EmploymentType)
        ? (rawEmployment as EmploymentType)
        : DEFAULT_FILTERS.employmentType,
    experienceLevel:
      rawExperience && VALID_EXPERIENCE_LEVELS.has(rawExperience as ExperienceLevel)
        ? (rawExperience as ExperienceLevel)
        : DEFAULT_FILTERS.experienceLevel,
    aiTool: getSingleParam(raw, "aiTool")?.trim() ?? "",
    hasSalary: getSingleParam(raw, "hasSalary") === "true",
    postedWithin:
      rawPostedWithin && VALID_POSTED_WITHIN.has(rawPostedWithin as PostedWithin)
        ? (rawPostedWithin as PostedWithin)
        : DEFAULT_FILTERS.postedWithin,
    sort:
      rawSort && VALID_SORTS.has(rawSort as JobBoardFilters["sort"])
        ? (rawSort as JobBoardFilters["sort"])
        : DEFAULT_FILTERS.sort,
  };
}

function toQueryParams(filters: JobBoardFilters): PublicJobsQueryParams {
  const params: PublicJobsQueryParams = {};
  if (filters.q) params.q = filters.q;
  if (filters.category) params.category = filters.category;
  if (filters.region) params.region = filters.region;
  if (filters.workMode) params.workMode = filters.workMode;
  if (filters.employmentType) params.employmentType = filters.employmentType;
  if (filters.experienceLevel) params.experienceLevel = filters.experienceLevel;
  if (filters.aiTool) params.aiTool = filters.aiTool;
  if (filters.hasSalary) params.hasSalary = true;
  if (filters.postedWithin) params.postedWithin = filters.postedWithin;
  params.sort = filters.sort;
  return params;
}

const getPublicMetaCached = cache(() => getPublicMeta());

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolvedSearchParams = await searchParams;
  const initialFilters = parseInitialFilters(resolvedSearchParams);

  let initialJobs: PublicJobSummary[] = [];
  let initialNextCursor: string | null = null;
  let initialMeta: PublicMeta = EMPTY_META;
  let dbUnavailable = false;

  if (!process.env.DATABASE_URL) {
    dbUnavailable = true;
  } else {
    try {
      const [page, meta] = await Promise.all([
        queryPublicJobs(toQueryParams(initialFilters)),
        getPublicMetaCached(),
      ]);
      initialJobs = page.jobs;
      initialNextCursor = page.nextCursor;
      initialMeta = meta;
    } catch (error) {
      console.error("[HomePage] Failed to load initial job board data:", error);
      dbUnavailable = true;
    }
  }

  return (
    <JobBoardClient
      initialJobs={initialJobs}
      initialNextCursor={initialNextCursor}
      initialMeta={initialMeta}
      initialFilters={initialFilters}
      dbUnavailable={dbUnavailable}
    />
  );
}
