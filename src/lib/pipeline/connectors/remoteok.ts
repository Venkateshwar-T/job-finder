import { fetchJson } from "../http";
import { htmlToCleanText } from "../prefilter";
import type { RawJobListing, SourceConnector, SourceRecord } from "../types";
import {
  asNonEmptyString,
  asPositiveInt,
  parseDateValue,
  resolveApplyUrl,
} from "./shared";

const DEFAULT_REMOTEOK_URL = "https://remoteok.com/api";

interface RemoteOkItem {
  legal?: string;
  last_updated?: number;
  id?: string | number;
  epoch?: number;
  date?: string;
  company?: string;
  company_logo?: string;
  logo?: string;
  position?: string;
  title?: string;
  tags?: string[];
  description?: string;
  location?: string;
  salary_min?: number;
  salary_max?: number;
  url?: string;
  apply_url?: string;
}

export const remoteokConnector: SourceConnector = {
  type: "remoteok",

  async fetchListings(source: SourceRecord): Promise<RawJobListing[]> {
    const feedUrl =
      asNonEmptyString(source.config.feedUrl) ?? DEFAULT_REMOTEOK_URL;
    const data = await fetchJson<RemoteOkItem[]>(feedUrl);
    if (!Array.isArray(data)) {
      return [];
    }

    const listings: RawJobListing[] = [];
    for (let index = 0; index < data.length; index += 1) {
      const item = data[index];
      if (!item || typeof item !== "object") continue;

      // RemoteOK's API always places a legal/metadata object at index 0.
      if (index === 0 && (item.legal !== undefined || !item.position)) {
        continue;
      }

      const title = asNonEmptyString(item.position ?? item.title);
      const applyUrl = resolveApplyUrl(
        item.apply_url ?? item.url,
        "https://remoteok.com",
      );
      if (!title || !applyUrl) continue;

      const salaryMin = asPositiveInt(item.salary_min);
      const salaryMax = asPositiveInt(item.salary_max);
      const hasSalary = salaryMin !== null || salaryMax !== null;

      listings.push({
        externalId: item.id !== undefined ? String(item.id) : undefined,
        title,
        companyName: asNonEmptyString(item.company) ?? "Unknown Company",
        companyLogoUrl:
          asNonEmptyString(item.company_logo ?? item.logo) ?? null,
        applyUrl,
        locationRaw: asNonEmptyString(item.location) ?? "Remote",
        workModeHint: "remote",
        salaryMinHint: salaryMin,
        salaryMaxHint: salaryMax,
        salaryCurrencyHint: hasSalary ? "USD" : null,
        salaryPeriodHint: hasSalary ? "year" : null,
        descriptionText: htmlToCleanText(item.description ?? ""),
        postedAt: parseDateValue(item.date ?? item.epoch),
        tags: Array.isArray(item.tags)
          ? item.tags
              .map((tag) => asNonEmptyString(tag))
              .filter((tag): tag is string => Boolean(tag))
          : [],
        rawPayload: item,
      });
    }

    return listings;
  },
};
