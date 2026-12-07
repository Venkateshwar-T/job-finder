import { fetchJson } from "../http";
import { htmlToCleanText } from "../prefilter";
import type { RawJobListing, SourceConnector, SourceRecord } from "../types";
import {
  inferEmploymentType,
  inferSalaryPeriod,
  inferWorkMode,
  parseDateValue,
  resolveApplyUrl,
} from "./shared";

interface HimalayasJobItem {
  title?: string;
  excerpt?: string;
  companyName?: string;
  companyLogo?: string;
  employmentType?: string;
  minSalary?: number | null;
  maxSalary?: number | null;
  salaryPeriod?: string | null;
  currency?: string | null;
  locationRestrictions?: string[];
  categories?: string[];
  parentCategories?: string[];
  description?: string;
  pubDate?: string | number;
  applicationLink?: string;
  guid?: string;
}

interface HimalayasApiResponse {
  jobs?: HimalayasJobItem[];
}

function buildLocationText(restrictions?: string[]): string | null {
  if (!Array.isArray(restrictions) || restrictions.length === 0) {
    return "Worldwide Remote";
  }
  const clean = restrictions.map((r) => r.trim()).filter(Boolean);
  return clean.length > 0 ? clean.join(", ") : "Worldwide Remote";
}

export const himalayasConnector: SourceConnector = {
  type: "himalayas",

  async fetchListings(source: SourceRecord): Promise<RawJobListing[]> {
    const baseFeedUrl =
      typeof source.config.feedUrl === "string" && source.config.feedUrl.trim()
        ? source.config.feedUrl.trim()
        : "https://himalayas.app/jobs/api";

    const url = new URL(baseFeedUrl);
    if (
      typeof source.config.limit === "number" &&
      Number.isFinite(source.config.limit) &&
      !url.searchParams.has("limit")
    ) {
      url.searchParams.set("limit", String(Math.max(1, Math.floor(source.config.limit))));
    }

    const payload = await fetchJson<HimalayasApiResponse>(url.toString());
    const jobsList = Array.isArray(payload.jobs) ? payload.jobs : [];
    const results: RawJobListing[] = [];

    for (const item of jobsList) {
      const title = item.title?.trim();
      const applyUrl =
        resolveApplyUrl(item.applicationLink, baseFeedUrl) ??
        resolveApplyUrl(item.guid, baseFeedUrl);

      if (!title || !applyUrl) {
        continue;
      }

      const descriptionText = htmlToCleanText(
        item.description || item.excerpt || title,
      );
      const locationRaw = buildLocationText(item.locationRestrictions);
      const tags = [
        ...(Array.isArray(item.categories) ? item.categories : []),
        ...(Array.isArray(item.parentCategories) ? item.parentCategories : []),
      ].filter(Boolean);

      results.push({
        externalId: item.guid?.trim() || undefined,
        title,
        companyName: item.companyName?.trim() || "Hiring Company",
        companyLogoUrl: resolveApplyUrl(item.companyLogo, baseFeedUrl),
        applyUrl,
        locationRaw,
        workModeHint: inferWorkMode(locationRaw, true),
        employmentTypeHint: inferEmploymentType(item.employmentType),
        salaryMinHint:
          typeof item.minSalary === "number" && item.minSalary > 0
            ? item.minSalary
            : null,
        salaryMaxHint:
          typeof item.maxSalary === "number" && item.maxSalary > 0
            ? item.maxSalary
            : null,
        salaryCurrencyHint: item.currency?.trim()?.toUpperCase() || null,
        salaryPeriodHint: inferSalaryPeriod(item.salaryPeriod),
        descriptionText,
        postedAt: parseDateValue(item.pubDate),
        tags,
        rawPayload: item,
      });
    }

    return results;
  },
};
