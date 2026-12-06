import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { getDb, jobs, type Database } from "@/db";
import { DEFAULT_USER_AGENT, fetchWithTimeout } from "./http";

export const LINK_CHECK_TIMEOUT_MS = 10_000;
export const DEFAULT_BATCH_LIMIT = 150;
export const DEFAULT_STALE_HOURS = 24;
export const DEFAULT_LINK_CHECK_CONCURRENCY = 5;

const FIRST_SEEN_EXPIRY_DAYS = 35;
const LAST_SEEN_EXPIRY_DAYS = 7;
const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;

const GENERIC_CAREERS_ROOTS = new Set([
  "/",
  "/careers",
  "/career",
  "/jobs",
  "/job",
  "/openings",
  "/positions",
  "/opportunities",
  "/join",
  "/join-us",
  "/work-with-us",
  "/talent",
  "/hiring",
]);

const LOCALE_CAREERS_ROOT_REGEX =
  /^\/[a-z]{2}(?:-[a-z]{2})?(?:\/(?:careers?|jobs?|openings|positions|opportunities|join(?:-us)?|work-with-us|talent|hiring))?$/i;

const ATS_BOARD_HOSTS = new Set([
  "boards.greenhouse.io",
  "job-boards.greenhouse.io",
  "jobs.lever.co",
  "jobs.ashbyhq.com",
]);

const JOB_ID_QUERY_PARAMS = new Set([
  "gh_jid",
  "ashby_jid",
  "jobid",
  "job_id",
  "postingid",
  "posting_id",
  "id",
  "jid",
  "reqid",
  "requisitionid",
]);

const CLOSED_JOB_MARKERS = [
  "this job is no longer available",
  "no longer accepting applications",
  "position has been filled",
  "this position has been filled",
  "this position is no longer available",
  "job not found",
  "job has expired",
  "this job has expired",
  "posting has expired",
  "this job has been closed",
  "job is no longer open",
  "no longer open for applications",
  "role has been filled",
];

export interface LinkCheckResult {
  active: boolean;
  reason?: string;
}

export interface RunLinkVerificationOptions {
  batchLimit?: number;
  staleHours?: number;
  db?: Database;
  fetchFn?: typeof fetch;
  now?: Date;
}

export interface LinkVerificationSummary {
  checked: number;
  deactivated: number;
}

function normalizePath(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, "").toLowerCase();
  return trimmed || "/";
}

function pathSegments(pathname: string): string[] {
  return pathname.split("/").filter(Boolean);
}

function hasJobIdentifyingQueryParam(parsed: URL): boolean {
  for (const [key, value] of parsed.searchParams.entries()) {
    if (JOB_ID_QUERY_PARAMS.has(key.toLowerCase()) && value.trim().length > 0) {
      return true;
    }
  }
  return false;
}

function isGenericCareersPath(normalizedPath: string): boolean {
  return (
    GENERIC_CAREERS_ROOTS.has(normalizedPath) ||
    LOCALE_CAREERS_ROOT_REGEX.test(normalizedPath)
  );
}

function isGenericCareersRedirect(
  originalUrl: string,
  finalUrl: string,
): boolean {
  if (!finalUrl) {
    return false;
  }

  let orig: URL;
  let final: URL;
  try {
    orig = new URL(originalUrl);
    final = new URL(finalUrl, orig);
  } catch {
    return false;
  }

  if (hasJobIdentifyingQueryParam(final)) {
    return false;
  }

  const origPath = normalizePath(orig.pathname);
  const finalPath = normalizePath(final.pathname);
  const origHasJobParam = hasJobIdentifyingQueryParam(orig);

  if (origPath === finalPath && !origHasJobParam) {
    return false;
  }

  if (
    isGenericCareersPath(finalPath) &&
    (!isGenericCareersPath(origPath) || origHasJobParam)
  ) {
    return true;
  }

  const origSegments = pathSegments(origPath);
  const finalSegments = pathSegments(finalPath);

  if (
    ATS_BOARD_HOSTS.has(final.hostname.toLowerCase()) &&
    finalSegments.length <= 1 &&
    (origSegments.length >= 2 || origHasJobParam)
  ) {
    return true;
  }

  return false;
}

async function performRequest(
  url: string,
  method: "HEAD" | "GET",
  fetchFn?: typeof fetch,
): Promise<Response> {
  const headers = new Headers({
    "user-agent": DEFAULT_USER_AGENT,
  });
  if (method === "GET") {
    headers.set(
      "accept",
      "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    );
  }

  if (!fetchFn) {
    return fetchWithTimeout(url, {
      method,
      headers,
      redirect: "follow",
      timeoutMs: LINK_CHECK_TIMEOUT_MS,
    });
  }

  return fetchFn(url, {
    method,
    headers,
    redirect: "follow",
    signal: AbortSignal.timeout(LINK_CHECK_TIMEOUT_MS),
  });
}

function evaluateResponseStatus(
  originalUrl: string,
  response: Response,
): LinkCheckResult | null {
  const locationHeader =
    response.status >= 300 && response.status < 400
      ? response.headers.get("location")
      : null;
  const redirectedTarget = locationHeader || response.url || "";

  if (isGenericCareersRedirect(originalUrl, redirectedTarget)) {
    return { active: false, reason: "generic_careers_redirect" };
  }

  if (response.status === 404 || response.status === 410) {
    return { active: false, reason: "http_404" };
  }

  if (
    response.status === 429 ||
    response.status >= 500 ||
    response.status === 401 ||
    response.status === 403
  ) {
    return { active: true, reason: "transient_error" };
  }

  return null;
}

function containsClosedMarker(bodyText: string): boolean {
  const normalized = bodyText.toLowerCase().replace(/\s+/g, " ");
  return CLOSED_JOB_MARKERS.some((marker) => normalized.includes(marker));
}

/**
 * Verifies whether an external job posting URL is still live via HTTP HEAD
 * (falling back to GET on 405/501) and detects 404/410, generic careers root
 * redirects, and explicit closed-posting page copy while treating transient
 * network/5xx/429 failures as active.
 */
export async function checkJobUrlStatus(
  url: string,
  fetchFn?: typeof fetch,
): Promise<LinkCheckResult> {
  let headResponse: Response;
  try {
    headResponse = await performRequest(url, "HEAD", fetchFn);
  } catch {
    return { active: true, reason: "transient_error" };
  }

  if (headResponse.status === 405 || headResponse.status === 501) {
    let getResponse: Response;
    try {
      getResponse = await performRequest(url, "GET", fetchFn);
    } catch {
      return { active: true, reason: "transient_error" };
    }

    const evaluated = evaluateResponseStatus(url, getResponse);
    if (evaluated) {
      return evaluated;
    }

    if (!getResponse.ok) {
      return { active: true, reason: "transient_error" };
    }

    try {
      const body = await getResponse.text();
      if (containsClosedMarker(body)) {
        return { active: false, reason: "closed_marker" };
      }
    } catch {
      return { active: true, reason: "transient_error" };
    }

    return { active: true };
  }

  const evaluated = evaluateResponseStatus(url, headResponse);
  if (evaluated) {
    return evaluated;
  }

  if (!headResponse.ok) {
    return { active: true, reason: "transient_error" };
  }

  return { active: true };
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) {
    return [];
  }

  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function runWorker(): Promise<void> {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      results[current] = await worker(items[current]);
    }
  }

  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

/**
 * Expires unrefreshed stale listings (firstSeenAt > 35d and lastSeenAt > 7d)
 * and verifies up to `batchLimit` active listings whose `lastVerifiedAt` is
 * null or older than `staleHours`.
 */
export async function runLinkVerification(
  options: RunLinkVerificationOptions = {},
): Promise<LinkVerificationSummary> {
  const batchLimit = options.batchLimit ?? DEFAULT_BATCH_LIMIT;
  const staleHours = options.staleHours ?? DEFAULT_STALE_HOURS;
  const db = options.db ?? getDb();
  const now = options.now ?? new Date();

  const firstSeenCutoff = new Date(
    now.getTime() - FIRST_SEEN_EXPIRY_DAYS * MS_PER_DAY,
  );
  const lastSeenCutoff = new Date(
    now.getTime() - LAST_SEEN_EXPIRY_DAYS * MS_PER_DAY,
  );
  const verifiedStaleCutoff = new Date(
    now.getTime() - staleHours * MS_PER_HOUR,
  );

  const staleExpired = await db
    .update(jobs)
    .set({ isActive: false })
    .where(
      and(
        eq(jobs.isActive, true),
        lt(jobs.firstSeenAt, firstSeenCutoff),
        lt(jobs.lastSeenAt, lastSeenCutoff),
      ),
    )
    .returning({ id: jobs.id });

  if (batchLimit <= 0) {
    return {
      checked: 0,
      deactivated: staleExpired.length,
    };
  }

  const candidates = await db
    .select({
      id: jobs.id,
      canonicalUrl: jobs.canonicalUrl,
    })
    .from(jobs)
    .where(
      and(
        eq(jobs.isActive, true),
        or(
          isNull(jobs.lastVerifiedAt),
          lt(jobs.lastVerifiedAt, verifiedStaleCutoff),
        ),
      ),
    )
    .orderBy(sql`${jobs.lastVerifiedAt} ASC NULLS FIRST`)
    .limit(batchLimit);

  const checkResults = await mapWithConcurrency(
    candidates,
    DEFAULT_LINK_CHECK_CONCURRENCY,
    async (job) => ({
      id: job.id,
      status: await checkJobUrlStatus(job.canonicalUrl, options.fetchFn),
    }),
  );

  const activeIds: string[] = [];
  const deadIds: string[] = [];

  for (const item of checkResults) {
    if (!item.status.active) {
      deadIds.push(item.id);
    } else {
      // Advance lastVerifiedAt for all active checks, including transient_error
      // (e.g. persistent WAF 403/429), so they do not starve the NULLS FIRST queue.
      activeIds.push(item.id);
    }
  }

  if (activeIds.length > 0) {
    await db
      .update(jobs)
      .set({ lastVerifiedAt: now })
      .where(inArray(jobs.id, activeIds));
  }

  if (deadIds.length > 0) {
    await db
      .update(jobs)
      .set({ isActive: false, lastVerifiedAt: now })
      .where(inArray(jobs.id, deadIds));
  }

  return {
    checked: candidates.length,
    deactivated: staleExpired.length + deadIds.length,
  };
}
