import { fetchJson } from "../http";
import { htmlToCleanText } from "../prefilter";
import type { RawJobListing, SourceConnector, SourceRecord } from "../types";
import {
  asNonEmptyString,
  inferEmploymentType,
  inferSalaryPeriod,
  inferWorkMode,
  parseDateValue,
  resolveApplyUrl,
} from "./shared";

interface JSearchApplyOption {
  publisher?: string;
  apply_link?: string;
  is_direct?: boolean;
}

interface JSearchJobItem {
  job_id?: string;
  job_title?: string;
  job_employment_type?: string;
  job_employment_types?: string[];
  job_apply_link?: string;
  job_apply_is_direct?: boolean;
  apply_options?: JSearchApplyOption[];
  job_description?: string;
  job_is_remote?: boolean;
  job_posted_at_timestamp?: number | null;
  job_posted_at_datetime_utc?: string | null;
  job_city?: string | null;
  job_state?: string | null;
  job_country?: string | null;
  employer_name?: string;
  employer_logo?: string | null;
  employer_website?: string | null;
  job_publisher?: string | null;
  job_min_salary?: number | null;
  job_max_salary?: number | null;
  job_salary_currency?: string | null;
  job_salary_period?: string | null;
}

interface JSearchApiResponse {
  status?: string;
  data?: JSearchJobItem[] | { jobs?: JSearchJobItem[] };
}

function buildJSearchLocation(item: JSearchJobItem): string | null {
  const parts = [item.job_city, item.job_state, item.job_country]
    .map((p) => (typeof p === "string" ? p.trim() : ""))
    .filter(Boolean);
  if (parts.length > 0) {
    return item.job_is_remote ? `Remote (${parts.join(", ")})` : parts.join(", ");
  }
  return item.job_is_remote ? "Remote" : null;
}

function pickBestJSearchApplyUrl(item: JSearchJobItem): string | null {
  const options = Array.isArray(item.apply_options) ? item.apply_options : [];
  const directOption = options.find((opt) => opt.is_direct && opt.apply_link);
  if (directOption?.apply_link) {
    const resolved = resolveApplyUrl(directOption.apply_link, "https://jsearch.p.rapidapi.com");
    if (resolved) return resolved;
  }

  return (
    resolveApplyUrl(item.job_apply_link, "https://jsearch.p.rapidapi.com") ??
    (options[0]?.apply_link
      ? resolveApplyUrl(options[0].apply_link, "https://jsearch.p.rapidapi.com")
      : null)
  );
}

export const jsearchConnector: SourceConnector = {
  type: "jsearch",

  async fetchListings(source: SourceRecord): Promise<RawJobListing[]> {
    const apiKey = process.env.RAPIDAPI_KEY?.trim();
    if (!apiKey) {
      throw new Error(
        `JSearch source "${source.name}" requires RAPIDAPI_KEY environment variable.`,
      );
    }

    const query = asNonEmptyString(source.config.query);
    if (!query) {
      throw new Error(`JSearch source "${source.name}" requires config.query`);
    }

    const url = new URL("https://jsearch.p.rapidapi.com/search-v2");
    url.searchParams.set("query", query);
    url.searchParams.set("page", "1");

    const numPages =
      typeof source.config.numPages === "number" &&
      Number.isFinite(source.config.numPages)
        ? Math.min(3, Math.max(1, Math.floor(source.config.numPages)))
        : 1;
    url.searchParams.set("num_pages", String(numPages));

    const remoteOnly = source.config.remoteOnly !== false;
    url.searchParams.set("remote_jobs_only", remoteOnly ? "true" : "false");

    const datePosted = asNonEmptyString(source.config.datePosted) ?? "month";
    url.searchParams.set("date_posted", datePosted);

    const country = asNonEmptyString(source.config.country);
    if (country) {
      url.searchParams.set("country", country.toLowerCase());
    }

    const payload = await fetchJson<JSearchApiResponse>(url.toString(), {
      headers: {
        "x-rapidapi-key": apiKey,
        "x-rapidapi-host": "jsearch.p.rapidapi.com",
      },
    });

    const jobsList = Array.isArray(payload.data)
      ? payload.data
      : Array.isArray(payload.data?.jobs)
        ? payload.data.jobs
        : [];
    const results: RawJobListing[] = [];

    for (const item of jobsList) {
      const title = item.job_title?.trim();
      const applyUrl = pickBestJSearchApplyUrl(item);
      if (!title || !applyUrl) {
        continue;
      }

      const locationRaw = buildJSearchLocation(item);
      const postedAt =
        parseDateValue(item.job_posted_at_datetime_utc) ??
        parseDateValue(item.job_posted_at_timestamp);

      const employmentHint =
        item.job_employment_type ??
        (Array.isArray(item.job_employment_types)
          ? item.job_employment_types[0]
          : undefined);

      results.push({
        externalId: item.job_id?.trim() || undefined,
        title,
        companyName: item.employer_name?.trim() || "Hiring Company",
        companyWebsite: resolveApplyUrl(
          item.employer_website,
          "https://jsearch.p.rapidapi.com",
        ),
        companyLogoUrl: resolveApplyUrl(
          item.employer_logo,
          "https://jsearch.p.rapidapi.com",
        ),
        applyUrl,
        locationRaw,
        workModeHint: inferWorkMode(
          locationRaw ?? title,
          item.job_is_remote === true ? true : undefined,
        ),
        employmentTypeHint: inferEmploymentType(employmentHint),
        salaryMinHint:
          typeof item.job_min_salary === "number" && item.job_min_salary > 0
            ? item.job_min_salary
            : null,
        salaryMaxHint:
          typeof item.job_max_salary === "number" && item.job_max_salary > 0
            ? item.job_max_salary
            : null,
        salaryCurrencyHint: item.job_salary_currency?.trim()?.toUpperCase() || null,
        salaryPeriodHint: inferSalaryPeriod(item.job_salary_period),
        descriptionText: htmlToCleanText(item.job_description || title),
        postedAt,
        tags: item.job_publisher ? [item.job_publisher.trim()] : [],
        rawPayload: item,
      });
    }

    return results;
  },
};
