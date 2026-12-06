import { fetchJson } from "../http";
import { htmlToCleanText } from "../prefilter";
import type { RawJobListing, SourceConnector, SourceRecord } from "../types";
import {
  asNonEmptyString,
  asPositiveInt,
  inferEmploymentType,
  inferSalaryPeriod,
  inferWorkMode,
  parseDateValue,
  resolveApplyUrl,
  resolveSourceCompanyName,
} from "./shared";

interface AshbyJob {
  id?: string;
  title?: string;
  location?: string;
  isRemote?: boolean;
  workplaceType?: string;
  employmentType?: string;
  publishedAt?: string;
  updatedAt?: string;
  jobUrl?: string;
  applyUrl?: string;
  descriptionHtml?: string;
  descriptionPlain?: string;
  department?: string;
  team?: string;
  compensation?: {
    summaryComponents?: Array<{
      minValue?: number;
      maxValue?: number;
      currencyCode?: string;
      interval?: string;
    }>;
  };
}

interface AshbyResponse {
  jobs?: AshbyJob[];
}

export const ashbyConnector: SourceConnector = {
  type: "ashby",

  async fetchListings(source: SourceRecord): Promise<RawJobListing[]> {
    const boardName =
      asNonEmptyString(source.config.boardName) ??
      asNonEmptyString(source.config.jobBoardName) ??
      asNonEmptyString(source.config.slug);
    if (!boardName) {
      throw new Error(`Ashby source "${source.name}" requires config.boardName`);
    }

    const url = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(boardName)}?includeCompensation=true`;
    const data = await fetchJson<AshbyResponse>(url);
    const jobs = Array.isArray(data.jobs) ? data.jobs : [];
    const fallbackCompany = resolveSourceCompanyName(source);

    const listings: RawJobListing[] = [];
    for (const job of jobs) {
      const title = asNonEmptyString(job.title);
      const applyUrl = resolveApplyUrl(job.jobUrl ?? job.applyUrl, url);
      if (!title || !applyUrl) continue;

      const locationRaw = asNonEmptyString(job.location) ?? null;
      const comp = job.compensation?.summaryComponents?.[0];
      const tags = [
        asNonEmptyString(job.department),
        asNonEmptyString(job.team),
      ].filter((tag): tag is string => Boolean(tag));

      listings.push({
        externalId: asNonEmptyString(job.id),
        title,
        companyName: fallbackCompany,
        companyWebsite: asNonEmptyString(source.config.companyWebsite) ?? null,
        applyUrl,
        locationRaw,
        workModeHint: inferWorkMode(
          job.workplaceType ?? locationRaw ?? title,
          job.isRemote,
        ),
        employmentTypeHint: inferEmploymentType(job.employmentType),
        salaryMinHint: asPositiveInt(comp?.minValue),
        salaryMaxHint: asPositiveInt(comp?.maxValue),
        salaryCurrencyHint: asNonEmptyString(comp?.currencyCode) ?? null,
        salaryPeriodHint: inferSalaryPeriod(comp?.interval),
        descriptionText:
          asNonEmptyString(job.descriptionPlain) ??
          htmlToCleanText(job.descriptionHtml ?? ""),
        postedAt: parseDateValue(job.publishedAt ?? job.updatedAt),
        tags,
        rawPayload: job,
      });
    }

    return listings;
  },
};
