import { fetchJson } from "../http";
import type {
  RawJobListing,
  SalaryPeriod,
  SourceConnector,
  SourceRecord,
} from "../types";
import {
  asNonEmptyString,
  inferEmploymentType,
  inferSalaryPeriod,
  inferWorkMode,
  resolveApplyUrl,
} from "./shared";

interface SerpApiApplyOption {
  title?: string;
  link?: string;
}

interface SerpApiDetectedExtensions {
  posted_at?: string;
  schedule_type?: string;
  salary?: string;
  work_from_home?: boolean;
}

interface SerpApiJobResult {
  title?: string;
  company_name?: string;
  location?: string;
  via?: string;
  share_link?: string;
  thumbnail?: string;
  description?: string;
  job_id?: string;
  detected_extensions?: SerpApiDetectedExtensions;
  apply_options?: SerpApiApplyOption[];
}

interface SerpApiResponse {
  jobs_results?: SerpApiJobResult[];
  error?: string;
}

const AGGREGATOR_HOST_REGEX =
  /(?:linkedin\.com|indeed\.|glassdoor\.|ziprecruiter\.com|naukri\.com|monster\.|jooble\.org|simplyhired\.|talent\.com|google\.com)/i;

/**
 * Parses relative Google Jobs age strings like "2 hours ago", "5 days ago",
 * "1 week ago", "1 month ago", or "today" into a Date relative to `now`.
 */
export function parseRelativePostedAt(
  raw: string | undefined,
  now: Date = new Date(),
): Date | null {
  if (!raw) return null;
  const text = raw.trim().toLowerCase();
  if (!text) return null;

  if (/\b(?:just\s+(?:posted|now)|today)\b/.test(text)) {
    return new Date(now.getTime());
  }
  if (/\byesterday\b/.test(text)) {
    return new Date(now.getTime() - 24 * 60 * 60 * 1000);
  }

  const match = text.match(
    /(\d+)\+?\s*(minute|min|hour|hr|day|week|wk|month|mo)s?\s*ago/,
  );
  if (!match) {
    const parsed = new Date(raw);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  const amount = Number.parseInt(match[1], 10);
  if (!Number.isFinite(amount) || amount < 0) return null;

  const unit = match[2];
  let ms = 0;
  if (unit === "minute" || unit === "min") {
    ms = amount * 60 * 1000;
  } else if (unit === "hour" || unit === "hr") {
    ms = amount * 60 * 60 * 1000;
  } else if (unit === "day") {
    ms = amount * 24 * 60 * 60 * 1000;
  } else if (unit === "week" || unit === "wk") {
    ms = amount * 7 * 24 * 60 * 60 * 1000;
  } else if (unit === "month" || unit === "mo") {
    ms = amount * 30 * 24 * 60 * 60 * 1000;
  }

  return new Date(now.getTime() - ms);
}

function pickBestApplyUrl(item: SerpApiJobResult): string | null {
  const options = Array.isArray(item.apply_options) ? item.apply_options : [];
  const validLinks = options
    .map((opt) => ({
      title: opt.title?.trim() ?? "",
      link: resolveApplyUrl(opt.link, "https://www.google.com"),
    }))
    .filter((opt): opt is { title: string; link: string } => opt.link !== null);

  const directCompany = validLinks.find((opt) => {
    try {
      const host = new URL(opt.link).hostname;
      return !AGGREGATOR_HOST_REGEX.test(host);
    } catch {
      return false;
    }
  });

  if (directCompany) {
    return directCompany.link;
  }

  if (validLinks[0]) {
    return validLinks[0].link;
  }

  return resolveApplyUrl(item.share_link, "https://www.google.com");
}

function parseSimpleSalaryText(raw?: string): {
  min: number | null;
  max: number | null;
  currency: string | null;
  period: SalaryPeriod | null;
} {
  if (!raw) {
    return { min: null, max: null, currency: null, period: null };
  }

  let currency: string | null = null;
  if (/₹|\binr\b/i.test(raw)) currency = "INR";
  else if (/€|\beur\b/i.test(raw)) currency = "EUR";
  else if (/£|\bgbp\b/i.test(raw)) currency = "GBP";
  else if (/\$|\busd\b/i.test(raw)) currency = "USD";

  const period = inferSalaryPeriod(raw);

  const numberMatches = Array.from(
    raw.matchAll(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*(k|l|lakh|lakhs)?/gi),
  );
  const parsedNumbers = numberMatches
    .map((m) => {
      const base = Number(m[1].replace(/,/g, ""));
      if (!Number.isFinite(base) || base <= 0) return null;
      const suffix = (m[2] ?? "").toLowerCase();
      if (suffix === "k") return Math.round(base * 1_000);
      if (suffix === "l" || suffix === "lakh" || suffix === "lakhs") {
        return Math.round(base * 100_000);
      }
      return Math.round(base);
    })
    .filter((n): n is number => n !== null);

  if (parsedNumbers.length === 0) {
    return { min: null, max: null, currency, period };
  }

  return {
    min: parsedNumbers[0],
    max: parsedNumbers[1] ?? parsedNumbers[0],
    currency,
    period,
  };
}

export const serpapiConnector: SourceConnector = {
  type: "serpapi",

  async fetchListings(source: SourceRecord): Promise<RawJobListing[]> {
    const apiKey = process.env.SERPAPI_API_KEY?.trim();
    if (!apiKey) {
      throw new Error(
        `SerpApi source "${source.name}" requires SERPAPI_API_KEY environment variable.`,
      );
    }

    const query = asNonEmptyString(source.config.query);
    if (!query) {
      throw new Error(
        `SerpApi source "${source.name}" requires config.query`,
      );
    }

    const url = new URL("https://serpapi.com/search.json");
    url.searchParams.set("engine", "google_jobs");
    url.searchParams.set("q", query);
    url.searchParams.set("api_key", apiKey);

    const gl = asNonEmptyString(source.config.gl);
    if (gl) url.searchParams.set("gl", gl);

    const hl = asNonEmptyString(source.config.hl) ?? "en";
    url.searchParams.set("hl", hl);

    const location = asNonEmptyString(source.config.location);
    if (location) url.searchParams.set("location", location);

    const ltype = asNonEmptyString(source.config.ltype);
    if (ltype) url.searchParams.set("ltype", ltype);

    const chips = asNonEmptyString(source.config.chips);
    if (chips) url.searchParams.set("chips", chips);

    const payload = await fetchJson<SerpApiResponse>(url.toString());
    if (payload.error) {
      throw new Error(`SerpApi error for "${source.name}": ${payload.error}`);
    }

    const jobsList = Array.isArray(payload.jobs_results)
      ? payload.jobs_results
      : [];
    const results: RawJobListing[] = [];
    const now = new Date();

    for (const item of jobsList) {
      const title = item.title?.trim();
      const applyUrl = pickBestApplyUrl(item);
      if (!title || !applyUrl) {
        continue;
      }

      const ext = item.detected_extensions;
      const locationRaw = item.location?.trim() || (ltype === "1" ? "Remote" : null);
      const isRemoteHint =
        ext?.work_from_home === true || ltype === "1" ? true : undefined;
      const salary = parseSimpleSalaryText(ext?.salary);

      results.push({
        externalId: item.job_id?.trim() || undefined,
        title,
        companyName: item.company_name?.trim() || "Hiring Company",
        companyLogoUrl: resolveApplyUrl(item.thumbnail, "https://www.google.com"),
        applyUrl,
        locationRaw,
        workModeHint: inferWorkMode(locationRaw ?? title, isRemoteHint),
        employmentTypeHint: inferEmploymentType(ext?.schedule_type),
        salaryMinHint: salary.min,
        salaryMaxHint: salary.max,
        salaryCurrencyHint: salary.currency,
        salaryPeriodHint: salary.period,
        descriptionText: (item.description?.trim() || title).replace(/\u0000/g, ""),
        postedAt: parseRelativePostedAt(ext?.posted_at, now),
        tags: item.via ? [item.via.replace(/^via\s+/i, "").trim()] : [],
        rawPayload: item,
      });
    }

    return results;
  },
};
