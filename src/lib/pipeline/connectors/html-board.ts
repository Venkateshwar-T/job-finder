import * as cheerio from "cheerio";
import { fetchText, fetchWithTimeout } from "../http";
import { htmlToCleanText } from "../prefilter";
import type { RawJobListing, SourceConnector, SourceRecord } from "../types";
import {
  asNonEmptyString,
  inferWorkMode,
  parseDateValue,
  resolveApplyUrl,
  resolveSourceCompanyName,
} from "./shared";

export const DEFAULT_HTML_BOARD_POLITE_DELAY_MS = 1_000;

export interface HtmlBoardSelectors {
  listing: string;
  title: string;
  link: string;
  company?: string;
  location?: string;
  description?: string;
  postedAt?: string;
  tags?: string;
}

interface RobotsRule {
  allow: boolean;
  pattern: string;
}

function parseRobotsGroups(
  robotsTxt: string,
): Map<string, RobotsRule[]> {
  const groups = new Map<string, RobotsRule[]>();
  let currentAgents: string[] = [];
  let sawRuleInCurrentGroup = false;

  for (const rawLine of robotsTxt.split(/\r?\n/)) {
    const line = rawLine.split("#")[0]?.trim() ?? "";
    if (!line) continue;

    const colonIdx = line.indexOf(":");
    if (colonIdx <= 0) continue;

    const field = line.slice(0, colonIdx).trim().toLowerCase();
    const value = line.slice(colonIdx + 1).trim();

    if (field === "user-agent") {
      if (sawRuleInCurrentGroup) {
        currentAgents = [];
        sawRuleInCurrentGroup = false;
      }
      const agent = value.toLowerCase();
      if (agent) {
        currentAgents.push(agent);
        if (!groups.has(agent)) {
          groups.set(agent, []);
        }
      }
    } else if (field === "disallow" || field === "allow") {
      sawRuleInCurrentGroup = true;
      for (const agent of currentAgents) {
        const rules = groups.get(agent) ?? [];
        rules.push({ allow: field === "allow", pattern: value });
        groups.set(agent, rules);
      }
    }
  }

  return groups;
}

function matchesRobotsPattern(path: string, pattern: string): boolean {
  if (!pattern) return false;
  if (pattern === "/") return path.startsWith("/");
  const regexBody = pattern
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*");
  const anchoredEnd = regexBody.endsWith("\\$")
    ? `${regexBody.slice(0, -2)}$`
    : regexBody;
  return new RegExp(`^${anchoredEnd}`).test(path);
}

/**
 * Evaluates standard robots.txt Allow/Disallow directives for a given path.
 * Uses longest-match precedence, favoring Allow on equal-length ties.
 */
export function isAllowedByRobotsTxt(
  robotsTxt: string,
  path: string,
  userAgent = "JobFinderBot",
): boolean {
  const groups = parseRobotsGroups(robotsTxt);
  const agentKey = userAgent.toLowerCase();
  const matchedRules =
    groups.get(agentKey) ?? groups.get("*") ?? [];

  let bestRule: RobotsRule | null = null;
  for (const rule of matchedRules) {
    if (!rule.pattern) continue;
    if (!matchesRobotsPattern(path, rule.pattern)) continue;
    if (
      !bestRule ||
      rule.pattern.length > bestRule.pattern.length ||
      (rule.pattern.length === bestRule.pattern.length && rule.allow)
    ) {
      bestRule = rule;
    }
  }

  return bestRule ? bestRule.allow : true;
}

async function checkRobotsCompliance(
  boardUrl: string,
  politeDelayMs: number,
): Promise<boolean> {
  const parsed = new URL(boardUrl);
  const robotsUrl = `${parsed.origin}/robots.txt`;
  try {
    const response = await fetchWithTimeout(robotsUrl, {
      timeoutMs: 5_000,
      politeDelayMs,
    });
    if (!response.ok) {
      return true;
    }
    const text = await response.text();
    return isAllowedByRobotsTxt(text, `${parsed.pathname}${parsed.search}`);
  } catch {
    return true;
  }
}

export const htmlBoardConnector: SourceConnector = {
  type: "html_board",

  async fetchListings(source: SourceRecord): Promise<RawJobListing[]> {
    const boardUrl = asNonEmptyString(source.config.boardUrl);
    const selectors = source.config.selectors as HtmlBoardSelectors | undefined;
    if (!boardUrl || !selectors?.listing || !selectors?.title || !selectors?.link) {
      throw new Error(
        `html_board source "${source.name}" requires config.boardUrl and config.selectors.{listing,title,link}`,
      );
    }

    const politeDelayMs =
      typeof source.config.politeDelayMs === "number"
        ? source.config.politeDelayMs
        : DEFAULT_HTML_BOARD_POLITE_DELAY_MS;

    if (source.config.checkRobotsTxt !== false) {
      const allowed = await checkRobotsCompliance(boardUrl, politeDelayMs);
      if (!allowed) {
        return [];
      }
    }

    const html = await fetchText(boardUrl, {
      politeDelayMs,
      headers: {
        accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
      },
    });

    const $ = cheerio.load(html);
    const fallbackCompany = resolveSourceCompanyName(source);
    const defaultWorkMode = inferWorkMode(
      asNonEmptyString(source.config.workModeHint),
    );
    const listings: RawJobListing[] = [];

    $(selectors.listing).each((_, element) => {
      const card = $(element);
      const title = asNonEmptyString(card.find(selectors.title).first().text());
      const linkEl = card.find(selectors.link).first();
      const rawHref =
        linkEl.attr("href") ??
        (card.is(selectors.link) ? card.attr("href") : undefined);
      const applyUrl = resolveApplyUrl(rawHref, boardUrl);

      if (!title || !applyUrl) {
        return;
      }

      const companyName =
        (selectors.company
          ? asNonEmptyString(card.find(selectors.company).first().text())
          : undefined) ?? fallbackCompany;

      const locationRaw = selectors.location
        ? asNonEmptyString(card.find(selectors.location).first().text()) ?? null
        : null;

      const descriptionHtml = selectors.description
        ? card.find(selectors.description).first().html() ?? ""
        : card.html() ?? "";

      let postedAt: Date | null = null;
      if (selectors.postedAt) {
        const timeEl = card.find(selectors.postedAt).first();
        postedAt = parseDateValue(
          timeEl.attr("datetime") ?? asNonEmptyString(timeEl.text()),
        );
      }

      const tags: string[] = [];
      if (selectors.tags) {
        card.find(selectors.tags).each((__, tagEl) => {
          const tag = asNonEmptyString($(tagEl).text());
          if (tag) tags.push(tag);
        });
      }

      listings.push({
        title,
        companyName,
        companyWebsite: asNonEmptyString(source.config.companyWebsite) ?? null,
        applyUrl,
        locationRaw,
        workModeHint: inferWorkMode(locationRaw ?? title) ?? defaultWorkMode,
        descriptionText: htmlToCleanText(descriptionHtml),
        postedAt,
        tags,
      });
    });

    return listings;
  },
};
