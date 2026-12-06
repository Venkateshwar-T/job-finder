import { XMLParser } from "fast-xml-parser";
import { canonicalizeUrl } from "../canonicalize";
import { htmlToCleanText } from "../prefilter";
import type {
  EmploymentType,
  RawJobListing,
  SalaryPeriod,
  SourceRecord,
  WorkMode,
} from "../types";

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
  trimValues: true,
  parseTagValue: false,
});

export function asNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function asPositiveInt(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? Math.round(value) : null;
  }
  if (typeof value === "string") {
    const cleaned = value.replace(/[^0-9.]/g, "");
    if (!cleaned) {
      return null;
    }
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null;
  }
  return null;
}

export function parseDateValue(value: unknown): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    const ms = value < 1_000_000_000_000 ? value * 1000 : value;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }
    const date = new Date(trimmed);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

export function inferWorkMode(
  raw?: string | null,
  isRemoteFlag?: boolean,
): WorkMode | undefined {
  if (isRemoteFlag === true) {
    return "remote";
  }
  const value = raw?.toLowerCase() ?? "";
  if (!value) {
    return undefined;
  }
  if (/\bremote\b|\banywhere\b|\bworldwide\b/i.test(value)) {
    return "remote";
  }
  if (/\bhybrid\b/i.test(value)) {
    return "hybrid";
  }
  if (/\bon[-\s]?site\b|\bin[-\s]?office\b|\bin[-\s]?person\b/i.test(value)) {
    return "onsite";
  }
  return undefined;
}

export function inferEmploymentType(
  raw?: string | null,
): EmploymentType | undefined {
  const value = raw?.toLowerCase().trim() ?? "";
  if (!value) {
    return undefined;
  }
  if (/full[\s_-]?time/i.test(value)) {
    return "full_time";
  }
  if (/part[\s_-]?time/i.test(value)) {
    return "part_time";
  }
  if (/freelance/i.test(value)) {
    return "freelance";
  }
  if (/contract|temp|fixed[\s_-]?term/i.test(value)) {
    return "contract";
  }
  return undefined;
}

export function inferSalaryPeriod(raw?: string | null): SalaryPeriod | null {
  const value = raw?.toLowerCase().trim() ?? "";
  if (!value) {
    return null;
  }
  if (/year|annual|annum/i.test(value)) {
    return "year";
  }
  if (/month/i.test(value)) {
    return "month";
  }
  if (/hour|\bhr\b/i.test(value)) {
    return "hour";
  }
  if (/project/i.test(value)) {
    return "project";
  }
  return null;
}

export function resolveApplyUrl(
  rawUrl: unknown,
  baseUrl?: string,
): string | null {
  const str = asNonEmptyString(rawUrl);
  if (!str) {
    return null;
  }
  return canonicalizeUrl(str, baseUrl);
}

export function resolveSourceCompanyName(
  source: SourceRecord,
  fallback = "Unknown Company",
): string {
  const fromConfig = asNonEmptyString(source.config.companyName);
  if (fromConfig) {
    return fromConfig;
  }
  const stripped = source.name
    .replace(/\s+(?:greenhouse|lever|ashby|board|careers|jobs|rss|feed)$/i, "")
    .trim();
  return stripped || source.name || fallback;
}

function asArray<T>(value: T | T[] | undefined | null): T[] {
  if (value === undefined || value === null) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
}

function extractXmlText(node: unknown): string | undefined {
  if (typeof node === "string") {
    return asNonEmptyString(node);
  }
  if (typeof node === "number") {
    return String(node);
  }
  if (node && typeof node === "object") {
    const obj = node as Record<string, unknown>;
    return asNonEmptyString(obj["#text"]) ?? asNonEmptyString(obj["@_href"]);
  }
  return undefined;
}

function extractAtomLink(linkNode: unknown): string | undefined {
  const links = asArray(linkNode);
  for (const link of links) {
    if (typeof link === "string") {
      return asNonEmptyString(link);
    }
    if (link && typeof link === "object") {
      const rec = link as Record<string, unknown>;
      const rel = asNonEmptyString(rec["@_rel"]);
      if (!rel || rel === "alternate") {
        const href = asNonEmptyString(rec["@_href"]);
        if (href) {
          return href;
        }
      }
    }
  }
  for (const link of links) {
    if (link && typeof link === "object") {
      const href = asNonEmptyString((link as Record<string, unknown>)["@_href"]);
      if (href) {
        return href;
      }
    }
  }
  return undefined;
}

function extractXmlCategories(node: unknown): string[] {
  const tags: string[] = [];
  for (const item of asArray(node)) {
    if (typeof item === "string") {
      const val = asNonEmptyString(item);
      if (val) tags.push(val);
    } else if (item && typeof item === "object") {
      const rec = item as Record<string, unknown>;
      const val =
        asNonEmptyString(rec["@_term"]) ?? asNonEmptyString(rec["#text"]);
      if (val) tags.push(val);
    }
  }
  return tags;
}

export function splitCompanyFromColonTitle(rawTitle: string): {
  companyName?: string;
  title: string;
} {
  const colonIdx = rawTitle.indexOf(": ");
  if (colonIdx <= 0) {
    return { title: rawTitle.trim() };
  }
  const companyName = rawTitle.slice(0, colonIdx).trim();
  const title = rawTitle.slice(colonIdx + 2).trim();
  if (!companyName || !title) {
    return { title: rawTitle.trim() };
  }
  return { companyName, title };
}

export interface RssParseOptions {
  source: SourceRecord;
  baseUrl: string;
  defaultWorkMode?: WorkMode;
  splitCompanyFromTitle?: boolean;
}

/**
 * Parses both RSS 2.0 (`rss.channel.item`) and Atom 1.0 (`feed.entry`) XML feeds
 * into normalized `RawJobListing` records.
 */
export function parseRssOrAtomXml(
  xml: string,
  options: RssParseOptions,
): RawJobListing[] {
  const parsed = xmlParser.parse(xml) as Record<string, unknown>;
  const listings: RawJobListing[] = [];

  const rss = parsed.rss as Record<string, unknown> | undefined;
  const channel = rss?.channel as Record<string, unknown> | undefined;

  if (channel) {
    const channelLink =
      extractXmlText(channel.link) ?? options.baseUrl;
    const channelTitle = extractXmlText(channel.title);
    const items = asArray(channel.item) as Array<Record<string, unknown>>;

    for (const item of items) {
      const rawTitle = extractXmlText(item.title);
      if (!rawTitle) continue;

      const rawLink =
        extractXmlText(item.link) ?? extractXmlText(item.guid);
      const applyUrl = resolveApplyUrl(rawLink, channelLink);
      if (!applyUrl) continue;

      let title = rawTitle;
      let companyName =
        extractXmlText(item.company) ??
        extractXmlText(item["dc:creator"]) ??
        extractXmlText(item.author);

      if (!companyName && options.splitCompanyFromTitle) {
        const split = splitCompanyFromColonTitle(rawTitle);
        companyName = split.companyName;
        title = split.title;
      }

      if (!companyName) {
        companyName =
          asNonEmptyString(options.source.config.companyName) ??
          channelTitle ??
          resolveSourceCompanyName(options.source);
      }

      const rawDescription =
        extractXmlText(item["content:encoded"]) ??
        extractXmlText(item.description) ??
        "";
      const locationRaw =
        extractXmlText(item.region) ??
        extractXmlText(item.location) ??
        (options.defaultWorkMode === "remote" ? "Remote" : null);
      const typeRaw = extractXmlText(item.type);

      listings.push({
        externalId: extractXmlText(item.guid) ?? applyUrl,
        title,
        companyName,
        companyWebsite: asNonEmptyString(options.source.config.companyWebsite) ?? null,
        applyUrl,
        locationRaw,
        workModeHint:
          inferWorkMode(locationRaw ?? title) ?? options.defaultWorkMode,
        employmentTypeHint: inferEmploymentType(typeRaw),
        descriptionText: htmlToCleanText(rawDescription),
        postedAt: parseDateValue(
          extractXmlText(item.pubDate) ?? extractXmlText(item["dc:date"]),
        ),
        tags: extractXmlCategories(item.category),
        rawPayload: item,
      });
    }

    return listings;
  }

  const feed = parsed.feed as Record<string, unknown> | undefined;
  if (feed) {
    const feedLink = extractAtomLink(feed.link) ?? options.baseUrl;
    const feedTitle = extractXmlText(feed.title);
    const entries = asArray(feed.entry) as Array<Record<string, unknown>>;

    for (const entry of entries) {
      const title = extractXmlText(entry.title);
      if (!title) continue;

      const rawLink = extractAtomLink(entry.link) ?? extractXmlText(entry.id);
      const applyUrl = resolveApplyUrl(rawLink, feedLink);
      if (!applyUrl) continue;

      const authorObj = entry.author as Record<string, unknown> | undefined;
      const companyName =
        extractXmlText(entry.company) ??
        extractXmlText(authorObj?.name) ??
        asNonEmptyString(options.source.config.companyName) ??
        feedTitle ??
        resolveSourceCompanyName(options.source);

      const rawDescription =
        extractXmlText(entry.content) ?? extractXmlText(entry.summary) ?? "";

      listings.push({
        externalId: extractXmlText(entry.id) ?? applyUrl,
        title,
        companyName,
        companyWebsite: asNonEmptyString(options.source.config.companyWebsite) ?? null,
        applyUrl,
        locationRaw: options.defaultWorkMode === "remote" ? "Remote" : null,
        workModeHint: inferWorkMode(title) ?? options.defaultWorkMode,
        descriptionText: htmlToCleanText(rawDescription),
        postedAt: parseDateValue(
          extractXmlText(entry.published) ?? extractXmlText(entry.updated),
        ),
        tags: extractXmlCategories(entry.category),
        rawPayload: entry,
      });
    }
  }

  return listings;
}
