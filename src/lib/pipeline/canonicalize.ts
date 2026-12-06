import { createHash } from "node:crypto";
import type { WorkMode } from "./types";

const TRACKING_QUERY_PARAMS = new Set([
  "ref",
  "source",
  "fbclid",
  "gclid",
  "trk",
  "mc_cid",
  "mc_eid",
]);

const LEGAL_SUFFIX_REGEX =
  /\b(?:inc|incorporated|llc|l\s+l\s+c|ltd|limited|corp|corporation|plc|gmbh|sarl|sas|pte|pty|bv|co)\s*$/i;

function normalizeWhitespace(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function isTrackingParam(key: string): boolean {
  const lower = key.toLowerCase();
  return lower.startsWith("utm_") || TRACKING_QUERY_PARAMS.has(lower);
}

/**
 * Canonicalizes an application URL by resolving optional relative paths,
 * enforcing http/https, lowercasing scheme/host, stripping tracking params
 * while preserving functional IDs (e.g., gh_jid, id), and trimming trailing slashes.
 */
export function canonicalizeUrl(
  rawUrl: string,
  baseUrl?: string,
): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = baseUrl !== undefined ? new URL(trimmed, baseUrl) : new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }

  if (!parsed.hostname) {
    return null;
  }

  parsed.hash = "";

  for (const key of [...parsed.searchParams.keys()]) {
    if (isTrackingParam(key)) {
      parsed.searchParams.delete(key);
    }
  }
  parsed.searchParams.sort();

  if (parsed.pathname.length > 1) {
    parsed.pathname = parsed.pathname.replace(/\/+$/, "") || "/";
  }

  return parsed.toString();
}

function normalizeCompanyName(companyName: string): string {
  let normalized = normalizeWhitespace(
    companyName.toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, " "),
  );

  while (LEGAL_SUFFIX_REGEX.test(normalized)) {
    const stripped = normalized.replace(LEGAL_SUFFIX_REGEX, "").trim();
    if (!stripped || stripped === normalized) {
      break;
    }
    normalized = stripped;
  }

  return normalized || normalizeWhitespace(companyName.toLowerCase());
}

function normalizeJobTitle(title: string): string {
  const withoutTags = title
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/\[[^\]]*\]/g, " ");

  const normalized = normalizeWhitespace(
    withoutTags.replace(/[^\p{L}\p{N}\s]+/gu, " "),
  );

  return normalized || normalizeWhitespace(title.toLowerCase());
}

function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

/**
 * Computes a deterministic SHA-256 fingerprint across normalized company name,
 * core job title (without parenthetical/bracket tags), and work mode.
 */
export function computeFingerprint(
  companyName: string,
  title: string,
  workMode: WorkMode,
): string {
  const companySlug = normalizeCompanyName(companyName);
  const coreTitle = normalizeJobTitle(title);
  return sha256Hex(`${companySlug}|${coreTitle}|${workMode}`);
}

/**
 * Computes a SHA-256 content hash of normalized title + description text
 * so unchanged listings can skip redundant LLM extraction.
 */
export function computeContentHash(
  title: string,
  descriptionText: string,
): string {
  const normTitle = normalizeWhitespace(title);
  const normDescription = normalizeWhitespace(descriptionText);
  return sha256Hex(`${normTitle}\n${normDescription}`);
}
