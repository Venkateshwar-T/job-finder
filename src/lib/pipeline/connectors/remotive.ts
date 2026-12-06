import { fetchJson } from "../http";
import { htmlToCleanText } from "../prefilter";
import type { RawJobListing, SourceConnector, SourceRecord } from "../types";
import {
  asNonEmptyString,
  inferEmploymentType,
  parseDateValue,
  resolveApplyUrl,
} from "./shared";

const DEFAULT_REMOTIVE_URL = "https://remotive.com/api/remote-jobs";

interface RemotiveJob {
  id?: number | string;
  url?: string;
  title?: string;
  company_name?: string;
  company_logo?: string;
  company_logo_url?: string;
  category?: string;
  tags?: string[];
  job_type?: string;
  publication_date?: string;
  candidate_required_location?: string;
  description?: string;
}

interface RemotiveResponse {
  jobs?: RemotiveJob[];
}

function buildRemotiveUrl(config: Record<string, unknown>): string {
  const customUrl = asNonEmptyString(config.feedUrl);
  const url = new URL(customUrl ?? DEFAULT_REMOTIVE_URL);
  const category = asNonEmptyString(config.category);
  const search = asNonEmptyString(config.search);
  if (category && !url.searchParams.has("category")) {
    url.searchParams.set("category", category);
  }
  if (search && !url.searchParams.has("search")) {
    url.searchParams.set("search", search);
  }
  return url.toString();
}

export const remotiveConnector: SourceConnector = {
  type: "remotive",

  async fetchListings(source: SourceRecord): Promise<RawJobListing[]> {
    const url = buildRemotiveUrl(source.config);
    const data = await fetchJson<RemotiveResponse>(url);
    const jobs = Array.isArray(data.jobs) ? data.jobs : [];

    const listings: RawJobListing[] = [];
    for (const job of jobs) {
      const title = asNonEmptyString(job.title);
      const applyUrl = resolveApplyUrl(job.url, "https://remotive.com");
      if (!title || !applyUrl) continue;

      const tags = Array.isArray(job.tags)
        ? job.tags
            .map((tag) => asNonEmptyString(tag))
            .filter((tag): tag is string => Boolean(tag))
        : [];
      const category = asNonEmptyString(job.category);
      if (category && !tags.includes(category)) {
        tags.push(category);
      }

      listings.push({
        externalId: job.id !== undefined ? String(job.id) : undefined,
        title,
        companyName: asNonEmptyString(job.company_name) ?? "Unknown Company",
        companyLogoUrl:
          asNonEmptyString(job.company_logo_url ?? job.company_logo) ?? null,
        applyUrl,
        locationRaw:
          asNonEmptyString(job.candidate_required_location) ?? "Remote",
        workModeHint: "remote",
        employmentTypeHint: inferEmploymentType(job.job_type),
        descriptionText: htmlToCleanText(job.description ?? ""),
        postedAt: parseDateValue(job.publication_date),
        tags,
        rawPayload: job,
      });
    }

    return listings;
  },
};
