import { fetchText } from "../http";
import { htmlToCleanText } from "../prefilter";
import type { RawJobListing, SourceConnector, SourceRecord } from "../types";
import {
  asNonEmptyString,
  asPositiveInt,
  inferEmploymentType,
  parseDateValue,
  parseRssOrAtomXml,
  resolveApplyUrl,
} from "./shared";

const DEFAULT_JOBICY_API_URL = "https://jobicy.com/api/v2/remote-jobs";

interface JobicyJob {
  id?: string | number;
  url?: string;
  jobTitle?: string;
  title?: string;
  companyName?: string;
  companyLogo?: string;
  jobGeo?: string;
  jobType?: string | string[];
  jobIndustry?: string | string[];
  jobDescription?: string;
  jobExcerpt?: string;
  pubDate?: string;
  annualSalaryMin?: string | number;
  annualSalaryMax?: string | number;
  salaryCurrency?: string;
}

interface JobicyResponse {
  jobs?: JobicyJob[];
}

function buildJobicyUrl(config: Record<string, unknown>): string {
  const customUrl =
    asNonEmptyString(config.feedUrl) ?? asNonEmptyString(config.apiUrl);
  const url = new URL(customUrl ?? DEFAULT_JOBICY_API_URL);

  const tag = asNonEmptyString(config.tag);
  const geo = asNonEmptyString(config.geo);
  const count = config.count;
  if (tag && !url.searchParams.has("tag")) {
    url.searchParams.set("tag", tag);
  }
  if (geo && !url.searchParams.has("geo")) {
    url.searchParams.set("geo", geo);
  }
  if (typeof count === "number" && count > 0 && !url.searchParams.has("count")) {
    url.searchParams.set("count", String(count));
  }
  return url.toString();
}

function normalizeStringList(value: string | string[] | undefined): string[] {
  if (!value) return [];
  const items = Array.isArray(value) ? value : [value];
  return items
    .map((item) => asNonEmptyString(item))
    .filter((item): item is string => Boolean(item));
}

export const jobicyConnector: SourceConnector = {
  type: "jobicy",

  async fetchListings(source: SourceRecord): Promise<RawJobListing[]> {
    const url = buildJobicyUrl(source.config);
    const body = await fetchText(url, {
      headers: {
        accept: "application/json, application/rss+xml, application/xml;q=0.9, */*;q=0.8",
      },
    });

    const trimmed = body.trim();
    if (/^<(?:!doctype\s+html|html)\b/i.test(trimmed)) {
      throw new Error(
        `Jobicy returned an HTML response (likely a WAF or challenge page) instead of JSON/RSS for "${source.name}"`,
      );
    }
    if (trimmed.startsWith("<")) {
      return parseRssOrAtomXml(trimmed, {
        source,
        baseUrl: url,
        defaultWorkMode: "remote",
      });
    }

    const parsed = JSON.parse(trimmed) as JobicyResponse;
    const jobs = Array.isArray(parsed.jobs) ? parsed.jobs : [];
    const listings: RawJobListing[] = [];

    for (const job of jobs) {
      const title = asNonEmptyString(job.jobTitle ?? job.title);
      const applyUrl = resolveApplyUrl(job.url, "https://jobicy.com");
      if (!title || !applyUrl) continue;

      const jobTypes = normalizeStringList(job.jobType);
      const industries = normalizeStringList(job.jobIndustry);
      const salaryMin = asPositiveInt(job.annualSalaryMin);
      const salaryMax = asPositiveInt(job.annualSalaryMax);
      const hasSalary = salaryMin !== null || salaryMax !== null;

      listings.push({
        externalId: job.id !== undefined ? String(job.id) : undefined,
        title,
        companyName: asNonEmptyString(job.companyName) ?? "Unknown Company",
        companyLogoUrl: asNonEmptyString(job.companyLogo) ?? null,
        applyUrl,
        locationRaw: asNonEmptyString(job.jobGeo) ?? "Remote",
        workModeHint: "remote",
        employmentTypeHint: inferEmploymentType(jobTypes[0]),
        salaryMinHint: salaryMin,
        salaryMaxHint: salaryMax,
        salaryCurrencyHint: hasSalary
          ? asNonEmptyString(job.salaryCurrency) ?? "USD"
          : null,
        salaryPeriodHint: hasSalary ? "year" : null,
        descriptionText: htmlToCleanText(
          job.jobDescription ?? job.jobExcerpt ?? "",
        ),
        postedAt: parseDateValue(job.pubDate),
        tags: industries,
        rawPayload: job,
      });
    }

    return listings;
  },
};
