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

interface LeverPosting {
  id?: string;
  text?: string;
  hostedUrl?: string;
  applyUrl?: string;
  createdAt?: number;
  workplaceType?: string;
  categories?: {
    commitment?: string;
    department?: string;
    location?: string;
    team?: string;
    allLocations?: string[];
  };
  description?: string;
  descriptionPlain?: string;
  lists?: Array<{ text?: string; content?: string }>;
  additional?: string;
  additionalPlain?: string;
  salaryRange?: {
    min?: number;
    max?: number;
    currency?: string;
    interval?: string;
  };
}

function buildLeverDescription(item: LeverPosting): string {
  const parts: string[] = [];
  const main =
    asNonEmptyString(item.descriptionPlain) ??
    htmlToCleanText(item.description ?? "");
  if (main) parts.push(main);

  if (Array.isArray(item.lists)) {
    for (const list of item.lists) {
      const heading = asNonEmptyString(list.text);
      const body = htmlToCleanText(list.content ?? "");
      if (heading && body) {
        parts.push(`${heading}\n${body}`);
      } else if (body) {
        parts.push(body);
      }
    }
  }

  const additional =
    asNonEmptyString(item.additionalPlain) ??
    htmlToCleanText(item.additional ?? "");
  if (additional) parts.push(additional);

  return parts.join("\n\n");
}

export const leverConnector: SourceConnector = {
  type: "lever",

  async fetchListings(source: SourceRecord): Promise<RawJobListing[]> {
    const company =
      asNonEmptyString(source.config.company) ??
      asNonEmptyString(source.config.site) ??
      asNonEmptyString(source.config.slug);
    if (!company) {
      throw new Error(`Lever source "${source.name}" requires config.company`);
    }

    const url = `https://api.lever.co/v0/postings/${encodeURIComponent(company)}?mode=json`;
    const data = await fetchJson<LeverPosting[]>(url);
    const postings = Array.isArray(data) ? data : [];
    const fallbackCompany = resolveSourceCompanyName(source);

    const listings: RawJobListing[] = [];
    for (const item of postings) {
      const title = asNonEmptyString(item.text);
      const applyUrl = resolveApplyUrl(item.hostedUrl ?? item.applyUrl, url);
      if (!title || !applyUrl) continue;

      const locationRaw =
        asNonEmptyString(item.categories?.location) ??
        asNonEmptyString(item.categories?.allLocations?.[0]) ??
        null;

      const tags = [
        asNonEmptyString(item.categories?.department),
        asNonEmptyString(item.categories?.team),
      ].filter((tag): tag is string => Boolean(tag));

      listings.push({
        externalId: asNonEmptyString(item.id),
        title,
        companyName: fallbackCompany,
        companyWebsite: asNonEmptyString(source.config.companyWebsite) ?? null,
        applyUrl,
        locationRaw,
        workModeHint: inferWorkMode(item.workplaceType ?? locationRaw ?? title),
        employmentTypeHint: inferEmploymentType(item.categories?.commitment),
        salaryMinHint: asPositiveInt(item.salaryRange?.min),
        salaryMaxHint: asPositiveInt(item.salaryRange?.max),
        salaryCurrencyHint: asNonEmptyString(item.salaryRange?.currency) ?? null,
        salaryPeriodHint: inferSalaryPeriod(item.salaryRange?.interval),
        descriptionText: buildLeverDescription(item),
        postedAt: parseDateValue(item.createdAt),
        tags,
        rawPayload: item,
      });
    }

    return listings;
  },
};
