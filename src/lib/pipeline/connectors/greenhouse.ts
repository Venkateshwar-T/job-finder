import { fetchJson } from "../http";
import { htmlToCleanText } from "../prefilter";
import type { RawJobListing, SourceConnector, SourceRecord } from "../types";
import {
  asNonEmptyString,
  inferWorkMode,
  parseDateValue,
  resolveApplyUrl,
  resolveSourceCompanyName,
} from "./shared";

interface GreenhouseJob {
  id?: string | number;
  title?: string;
  absolute_url?: string;
  updated_at?: string;
  first_published?: string;
  location?: { name?: string };
  content?: string;
  company_name?: string;
  departments?: Array<{ name?: string }>;
}

interface GreenhouseResponse {
  jobs?: GreenhouseJob[];
}

export const greenhouseConnector: SourceConnector = {
  type: "greenhouse",

  async fetchListings(source: SourceRecord): Promise<RawJobListing[]> {
    const boardToken =
      asNonEmptyString(source.config.boardToken) ??
      asNonEmptyString(source.config.token);
    if (!boardToken) {
      throw new Error(`Greenhouse source "${source.name}" requires config.boardToken`);
    }

    const url = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(boardToken)}/jobs?content=true`;
    const data = await fetchJson<GreenhouseResponse>(url);
    const jobs = Array.isArray(data.jobs) ? data.jobs : [];
    const fallbackCompany = resolveSourceCompanyName(source);

    const listings: RawJobListing[] = [];
    for (const job of jobs) {
      const title = asNonEmptyString(job.title);
      const applyUrl = resolveApplyUrl(job.absolute_url, url);
      if (!title || !applyUrl) continue;

      const locationRaw = asNonEmptyString(job.location?.name) ?? null;
      const tags = (job.departments ?? [])
        .map((dept) => asNonEmptyString(dept.name))
        .filter((name): name is string => Boolean(name));

      listings.push({
        externalId: job.id !== undefined ? String(job.id) : undefined,
        title,
        companyName: asNonEmptyString(job.company_name) ?? fallbackCompany,
        companyWebsite: asNonEmptyString(source.config.companyWebsite) ?? null,
        applyUrl,
        locationRaw,
        workModeHint: inferWorkMode(locationRaw ?? title),
        descriptionText: htmlToCleanText(job.content ?? ""),
        postedAt: parseDateValue(job.first_published ?? job.updated_at),
        tags,
        rawPayload: job,
      });
    }

    return listings;
  },
};
