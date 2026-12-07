import type {
  PublicJobDetail,
  PublicJobSummary,
  PublicSalary,
  RegionFilter,
} from "@/db/queries";
import type {
  EmploymentType,
  ExperienceLevel,
  RoleCategory,
  SalaryPeriod,
  WorkMode,
} from "@/db/schema";

export type PublicJobCardData = Omit<PublicJobSummary, "postedAt" | "firstSeenAt"> & {
  postedAt: Date | string | null;
  firstSeenAt: Date | string;
};

export type PublicJobDetailData = Omit<PublicJobDetail, "postedAt" | "firstSeenAt"> & {
  postedAt: Date | string | null;
  firstSeenAt: Date | string;
};

export const ROLE_CATEGORY_LABELS: Record<RoleCategory, string> = {
  ai_video_editor: "AI Video & Gen",
  video_editor: "Video & Reels",
  content_creator: "Content Creators",
  social_media_manager: "Social & Marketing",
  photographer: "Photography",
  other_creative: "Creative & Production",
};

export const ROLE_CATEGORY_ORDER: RoleCategory[] = [
  "ai_video_editor",
  "video_editor",
  "content_creator",
  "social_media_manager",
  "photographer",
  "other_creative",
];

export const WORK_MODE_LABELS: Record<WorkMode, string> = {
  remote: "Remote",
  hybrid: "Hybrid",
  onsite: "On-site",
  unknown: "Flexible",
};

export const EMPLOYMENT_TYPE_LABELS: Record<EmploymentType, string> = {
  full_time: "Full-time",
  part_time: "Part-time",
  contract: "Contract",
  freelance: "Freelance",
  unknown: "Unspecified",
};

export const EXPERIENCE_LEVEL_LABELS: Record<ExperienceLevel, string> = {
  entry: "Entry-level",
  mid: "Mid-level",
  senior: "Senior",
  lead: "Lead / Director",
  unknown: "Level unspecified",
};

export const POSTED_WITHIN_OPTIONS = [
  { value: "", label: "Any time" },
  { value: "24h", label: "Last 24 hours" },
  { value: "3d", label: "Last 3 days" },
  { value: "7d", label: "Last 7 days" },
  { value: "14d", label: "Last 14 days" },
  { value: "30d", label: "Last 30 days" },
] as const;

export const SORT_OPTIONS = [
  { value: "fresh", label: "Latest First" },
  { value: "salary", label: "Highest Salary" },
] as const;

const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: "$",
  EUR: "€",
  GBP: "£",
  INR: "₹",
  CAD: "CA$",
  AUD: "A$",
};

const PERIOD_SUFFIX: Record<SalaryPeriod, string> = {
  year: "/ yr",
  month: "/ mo",
  hour: "/ hr",
  project: "/ project",
};

function formatCurrencyAmount(
  amount: number,
  currencySymbol: string,
  period: SalaryPeriod | null,
): string {
  const useCompact = (period === "year" || period === "month" || period === null) && amount >= 1000;
  if (useCompact) {
    const thousands = amount / 1000;
    const formatted = Number.isInteger(thousands)
      ? String(thousands)
      : thousands.toFixed(1).replace(/\.0$/, "");
    return `${currencySymbol}${formatted}k`;
  }

  return `${currencySymbol}${amount.toLocaleString("en-US")}`;
}

export function formatSalary(salary: PublicSalary | null): string {
  if (!salary || (salary.min === null && salary.max === null)) {
    return "Salary undisclosed";
  }

  const rawCurrency = (salary.currency ?? "USD").toUpperCase();
  const symbol = CURRENCY_SYMBOLS[rawCurrency] ?? `${rawCurrency} `;
  const period = salary.period ?? null;
  const suffix = period ? ` ${PERIOD_SUFFIX[period]}` : "";

  if (salary.min !== null && salary.max !== null) {
    if (salary.min === salary.max) {
      return `${formatCurrencyAmount(salary.min, symbol, period)}${suffix}`;
    }
    return `${formatCurrencyAmount(salary.min, symbol, period)}–${formatCurrencyAmount(salary.max, symbol, period)}${suffix}`;
  }

  if (salary.min !== null) {
    return `${formatCurrencyAmount(salary.min, symbol, period)}+${suffix}`;
  }

  return `Up to ${formatCurrencyAmount(salary.max!, symbol, period)}${suffix}`;
}

export function formatRelativeTime(
  postedAt: Date | string | null,
  firstSeenAt: Date | string,
  now: Date = new Date(),
): string {
  const source = postedAt ?? firstSeenAt;
  const date = source instanceof Date ? source : new Date(source);
  if (Number.isNaN(date.getTime())) {
    return "Recently";
  }

  const diffMs = Math.max(0, now.getTime() - date.getTime());
  const diffMinutes = Math.floor(diffMs / 60_000);
  if (diffMinutes < 60) {
    return diffMinutes <= 1 ? "Just now" : `${diffMinutes}m ago`;
  }

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return `${diffHours}h ago`;
  }

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) {
    return `${diffDays}d ago`;
  }

  const diffWeeks = Math.floor(diffDays / 7);
  if (diffDays < 30) {
    return `${diffWeeks}w ago`;
  }

  const diffMonths = Math.max(1, Math.floor(diffDays / 30));
  return `${diffMonths}mo ago`;
}

export function getRelativeTimeBadgeTone(
  postedAt: Date | string | null,
  firstSeenAt: Date | string,
  now: Date = new Date(),
): { className: string; isFreshHighlight: boolean } {
  const source = postedAt ?? firstSeenAt;
  const date = source instanceof Date ? source : new Date(source);
  const ageHours = Number.isNaN(date.getTime())
    ? Number.POSITIVE_INFINITY
    : Math.max(0, (now.getTime() - date.getTime()) / 3_600_000);

  if (ageHours <= 48) {
    return {
      isFreshHighlight: true,
      className:
        "inline-flex shrink-0 items-center gap-1 rounded-md border border-[#A7F3D0] bg-[#ECFDF5] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#047857] tabular-nums",
    };
  }

  return {
    isFreshHighlight: false,
    className:
      "inline-flex shrink-0 items-center rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#1D4ED8] tabular-nums",
  };
}

export function partitionAiTools(
  aiTools: readonly string[],
  maxVisible = 4,
): { visible: string[]; overflowCount: number } {
  const safeMax = Math.max(0, maxVisible);
  const visible = aiTools.slice(0, safeMax);
  const overflowCount = Math.max(0, aiTools.length - visible.length);
  return { visible, overflowCount };
}

export function formatRoleCategory(category: RoleCategory): string {
  return ROLE_CATEGORY_LABELS[category] ?? "Creative Role";
}

export function formatWorkMode(workMode: WorkMode): string {
  return WORK_MODE_LABELS[workMode] ?? "Flexible";
}

export function formatEmploymentType(employmentType: EmploymentType): string {
  return EMPLOYMENT_TYPE_LABELS[employmentType] ?? "Unspecified";
}

export function formatExperienceLevel(level: ExperienceLevel): string {
  return EXPERIENCE_LEVEL_LABELS[level] ?? "Level unspecified";
}

export function getCompanyInitials(companyName: string): string {
  const words = companyName
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export function getSafeExternalUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export interface JobBoardFilters {
  q: string;
  category: RoleCategory | "";
  region: RegionFilter | "";
  workMode: WorkMode | "";
  employmentType: EmploymentType | "";
  experienceLevel: ExperienceLevel | "";
  aiTool: string;
  hasSalary: boolean;
  postedWithin: "" | "24h" | "3d" | "7d" | "14d" | "30d";
  sort: "fresh" | "salary";
}

export const DEFAULT_FILTERS: JobBoardFilters = {
  q: "",
  category: "",
  region: "",
  workMode: "",
  employmentType: "",
  experienceLevel: "",
  aiTool: "",
  hasSalary: false,
  postedWithin: "",
  sort: "fresh",
};

export function countSecondaryFilters(filters: JobBoardFilters): number {
  let count = 0;
  if (filters.workMode) count += 1;
  if (filters.employmentType) count += 1;
  if (filters.experienceLevel) count += 1;
  if (filters.aiTool) count += 1;
  if (filters.hasSalary) count += 1;
  if (filters.postedWithin) count += 1;
  return count;
}

export function hasActiveFilters(filters: JobBoardFilters): boolean {
  return (
    filters.q.trim().length > 0 ||
    filters.category !== "" ||
    countSecondaryFilters(filters) > 0 ||
    filters.sort !== "fresh"
  );
}

export function resetBoardFilters(prev: JobBoardFilters): JobBoardFilters {
  return {
    ...DEFAULT_FILTERS,
    region: prev.region,
  };
}

export function buildJobsApiSearchParams(
  filters: JobBoardFilters,
  cursor?: string | null,
): URLSearchParams {
  const params = new URLSearchParams();
  const q = filters.q.trim();
  if (q) params.set("q", q);
  if (filters.category) params.set("category", filters.category);
  if (filters.region) params.set("region", filters.region);
  if (filters.workMode) params.set("workMode", filters.workMode);
  if (filters.employmentType) params.set("employmentType", filters.employmentType);
  if (filters.experienceLevel) params.set("experienceLevel", filters.experienceLevel);
  if (filters.aiTool) params.set("aiTool", filters.aiTool);
  if (filters.hasSalary) params.set("hasSalary", "true");
  if (filters.postedWithin) params.set("postedWithin", filters.postedWithin);
  if (filters.sort && filters.sort !== "fresh") params.set("sort", filters.sort);
  if (cursor) params.set("cursor", cursor);
  return params;
}

export function mergePaginatedJobs(
  existing: readonly PublicJobCardData[],
  incoming: readonly PublicJobCardData[],
): PublicJobCardData[] {
  const seen = new Set(existing.map((item) => item.id));
  const merged = [...existing];
  for (const item of incoming) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}
