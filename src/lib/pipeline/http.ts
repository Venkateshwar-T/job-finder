export const DEFAULT_TIMEOUT_MS = 15_000;
export const DEFAULT_USER_AGENT =
  "JobFinderBot/1.0 (+https://github.com/job-finder; public-job-feed-aggregator)";

export interface FetchWithTimeoutOptions extends RequestInit {
  timeoutMs?: number;
  politeDelayMs?: number;
}

const lastHostRequestAt = new Map<string, number>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function applyPoliteHostDelay(url: string, delayMs: number): Promise<void> {
  if (delayMs <= 0) {
    return;
  }

  let hostname: string;
  try {
    hostname = new URL(url).hostname.toLowerCase();
  } catch {
    return;
  }

  const now = Date.now();
  const previous = lastHostRequestAt.get(hostname);
  if (previous !== undefined) {
    const elapsed = now - previous;
    if (elapsed < delayMs) {
      await sleep(delayMs - elapsed);
    }
  }
  lastHostRequestAt.set(hostname, Date.now());
}

export function resetHostDelayTracker(): void {
  lastHostRequestAt.clear();
}

/**
 * Performs an HTTP fetch with a 15s default AbortSignal timeout, descriptive
 * User-Agent header, and optional per-host polite delay.
 */
export async function fetchWithTimeout(
  url: string,
  options: FetchWithTimeoutOptions = {},
): Promise<Response> {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, politeDelayMs = 0, headers: initHeaders, signal: callerSignal, ...rest } = options;

  await applyPoliteHostDelay(url, politeDelayMs);

  const headers = new Headers(initHeaders);
  if (!headers.has("user-agent")) {
    headers.set("user-agent", DEFAULT_USER_AGENT);
  }

  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const signal = callerSignal
    ? AbortSignal.any([callerSignal, timeoutSignal])
    : timeoutSignal;

  return fetch(url, {
    ...rest,
    headers,
    signal,
  });
}

export async function fetchJson<T = unknown>(
  url: string,
  options: FetchWithTimeoutOptions = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has("accept")) {
    headers.set("accept", "application/json, text/plain;q=0.9, */*;q=0.8");
  }

  const response = await fetchWithTimeout(url, { ...options, headers });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText} fetching ${url}`);
  }
  return (await response.json()) as T;
}

export async function fetchText(
  url: string,
  options: FetchWithTimeoutOptions = {},
): Promise<string> {
  const response = await fetchWithTimeout(url, options);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText} fetching ${url}`);
  }
  return response.text();
}
