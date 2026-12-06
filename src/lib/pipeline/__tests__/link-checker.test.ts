import { afterEach, describe, expect, it, vi } from "vitest";
import type { Database } from "@/db";
import { checkJobUrlStatus, runLinkVerification } from "../link-checker";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function makeResponse(
  body: string | null,
  init: ResponseInit & { url?: string } = {},
): Response {
  const { url, ...responseInit } = init;
  const response = new Response(body, responseInit);
  if (url !== undefined) {
    Object.defineProperty(response, "url", {
      value: url,
      configurable: true,
    });
  }
  return response;
}

describe("checkJobUrlStatus", () => {
  it("returns { active: true } when HEAD returns HTTP 200", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse(null, {
        status: 200,
        url: "https://company.com/jobs/123",
      }),
    );

    const result = await checkJobUrlStatus(
      "https://company.com/jobs/123",
      fetchMock,
    );

    expect(result).toEqual({ active: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]?.method).toBe("HEAD");
  });

  it("returns { active: false, reason: 'http_404' } for HTTP 404 or 410", async () => {
    const fetch404 = vi
      .fn<typeof fetch>()
      .mockResolvedValue(makeResponse(null, { status: 404 }));
    const fetch410 = vi
      .fn<typeof fetch>()
      .mockResolvedValue(makeResponse(null, { status: 410 }));

    await expect(
      checkJobUrlStatus("https://company.com/jobs/123", fetch404),
    ).resolves.toEqual({ active: false, reason: "http_404" });

    await expect(
      checkJobUrlStatus("https://company.com/jobs/123", fetch410),
    ).resolves.toEqual({ active: false, reason: "http_404" });
  });

  it("falls back to GET on HEAD 405 and detects closed-posting markers", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(makeResponse(null, { status: 405 }))
      .mockResolvedValueOnce(
        makeResponse(
          "<html><body><h1>Video Editor</h1><p>Sorry, we are No Longer Accepting Applications for this role.</p></body></html>",
          {
            status: 200,
            headers: { "content-type": "text/html" },
            url: "https://company.com/jobs/123",
          },
        ),
      );

    const result = await checkJobUrlStatus(
      "https://company.com/jobs/123",
      fetchMock,
    );

    expect(result).toEqual({ active: false, reason: "closed_marker" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][1]?.method).toBe("HEAD");
    expect(fetchMock.mock.calls[1][1]?.method).toBe("GET");
  });

  it("falls back to GET on HEAD 501 and stays active when no closed markers exist", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(makeResponse(null, { status: 501 }))
      .mockResolvedValueOnce(
        makeResponse(
          "<html><body><h1>AI Video Editor</h1><button>Apply now</button></body></html>",
          {
            status: 200,
            headers: { "content-type": "text/html" },
            url: "https://company.com/jobs/123",
          },
        ),
      );

    const result = await checkJobUrlStatus(
      "https://company.com/jobs/123",
      fetchMock,
    );

    expect(result).toEqual({ active: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][1]?.method).toBe("GET");
  });

  it("returns { active: false, reason: 'generic_careers_redirect' } when redirected to generic careers root", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse(null, {
        status: 200,
        url: "https://company.com/careers",
      }),
    );

    const result = await checkJobUrlStatus(
      "https://company.com/jobs/123",
      fetchMock,
    );

    expect(result).toEqual({
      active: false,
      reason: "generic_careers_redirect",
    });

    const localeFetch = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse(null, {
        status: 200,
        url: "https://company.com/en/careers",
      }),
    );
    await expect(
      checkJobUrlStatus("https://company.com/careers/video-editor", localeFetch),
    ).resolves.toEqual({ active: false, reason: "generic_careers_redirect" });

    const atsRootFetch = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse(null, {
        status: 200,
        url: "https://boards.greenhouse.io/acme",
      }),
    );
    await expect(
      checkJobUrlStatus(
        "https://boards.greenhouse.io/acme/jobs/4201",
        atsRootFetch,
      ),
    ).resolves.toEqual({ active: false, reason: "generic_careers_redirect" });

    const singleSegmentGhJidFetch = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse(null, {
        status: 200,
        url: "https://boards.greenhouse.io/acme",
      }),
    );
    await expect(
      checkJobUrlStatus(
        "https://boards.greenhouse.io/acme?gh_jid=123",
        singleSegmentGhJidFetch,
      ),
    ).resolves.toEqual({ active: false, reason: "generic_careers_redirect" });

    const localeTalentFetch = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse(null, {
        status: 200,
        url: "https://company.com/en/talent",
      }),
    );
    await expect(
      checkJobUrlStatus("https://company.com/en/talent/video-editor", localeTalentFetch),
    ).resolves.toEqual({ active: false, reason: "generic_careers_redirect" });

    const localeHiringFetch = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse(null, {
        status: 200,
        url: "https://company.com/fr-fr/hiring",
      }),
    );
    await expect(
      checkJobUrlStatus("https://company.com/fr-fr/hiring/video-editor", localeHiringFetch),
    ).resolves.toEqual({ active: false, reason: "generic_careers_redirect" });
  });

  it("uses fetchWithTimeout with descriptive User-Agent when fetchFn is omitted", async () => {
    const globalFetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse(null, {
        status: 200,
        url: "https://company.com/jobs/123",
      }),
    );
    vi.stubGlobal("fetch", globalFetchMock);

    const result = await checkJobUrlStatus("https://company.com/jobs/123");

    expect(result).toEqual({ active: true });
    expect(globalFetchMock).toHaveBeenCalledTimes(1);
    const [, init] = globalFetchMock.mock.calls[0];
    const headers = new Headers(init?.headers);
    expect(headers.get("user-agent")).toMatch(/JobFinder/i);
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("does not flag redirects that preserve a job slug or job ID query parameter", async () => {
    const slugRedirectFetch = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse(null, {
        status: 200,
        url: "https://company.com/jobs/ai-video-editor-123",
      }),
    );
    const queryIdRedirectFetch = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse(null, {
        status: 200,
        url: "https://company.com/careers?gh_jid=123",
      }),
    );

    await expect(
      checkJobUrlStatus("https://company.com/jobs/123", slugRedirectFetch),
    ).resolves.toEqual({ active: true });

    await expect(
      checkJobUrlStatus("https://company.com/jobs/123", queryIdRedirectFetch),
    ).resolves.toEqual({ active: true });
  });

  it("keeps job active with transient_error on network timeout, 5xx, or 429", async () => {
    const timeoutFetch = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new DOMException("The operation timed out.", "TimeoutError"));
    const serverErrorFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(makeResponse(null, { status: 503 }));
    const rateLimitFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(makeResponse(null, { status: 429 }));

    await expect(
      checkJobUrlStatus("https://company.com/jobs/123", timeoutFetch),
    ).resolves.toEqual({ active: true, reason: "transient_error" });

    await expect(
      checkJobUrlStatus("https://company.com/jobs/123", serverErrorFetch),
    ).resolves.toEqual({ active: true, reason: "transient_error" });

    await expect(
      checkJobUrlStatus("https://company.com/jobs/123", rateLimitFetch),
    ).resolves.toEqual({ active: true, reason: "transient_error" });
  });
});

interface MockJobRow {
  id: string;
  canonicalUrl: string;
  isActive: boolean;
  firstSeenAt: Date;
  lastSeenAt: Date;
  lastVerifiedAt: Date | null;
}

function extractTargetedRowIds(
  condition: unknown,
  knownIds: Set<string>,
): string[] {
  const found = new Set<string>();
  const visited = new Set<unknown>();

  function walk(node: unknown): void {
    if (node === null || node === undefined || visited.has(node)) {
      return;
    }
    if (typeof node === "string") {
      if (knownIds.has(node)) {
        found.add(node);
      }
      return;
    }
    if (typeof node !== "object") {
      return;
    }
    visited.add(node);
    if (Array.isArray(node)) {
      for (const item of node) {
        walk(item);
      }
      return;
    }
    for (const [key, value] of Object.entries(node)) {
      if (key === "table" || key === "schema") {
        continue;
      }
      walk(value);
    }
  }

  walk(condition);
  return [...found];
}

function createMockDb(initialRows: MockJobRow[]) {
  const rows = initialRows.map((row) => ({ ...row }));
  const knownIds = new Set(rows.map((row) => row.id));
  const updateCalls: Array<{
    set: Record<string, unknown>;
    ids: string[];
    kind: "stale_expiry" | "verified_healthy" | "verified_dead";
  }> = [];

  const mockDb = {
    update: vi.fn(() => ({
      set: vi.fn((values: Record<string, unknown>) => ({
        where: vi.fn((condition: unknown) => {
          const isStaleExpiry =
            values.isActive === false && values.lastVerifiedAt === undefined;

          if (isStaleExpiry) {
            return {
              returning: vi.fn(async () => {
                // Simulate SQL: isActive = true AND firstSeenAt < now - 35d AND lastSeenAt < now - 7d
                const nowMs = Date.parse("2026-12-06T12:00:00Z");
                const firstSeenCutoff = nowMs - 35 * 24 * 60 * 60 * 1000;
                const lastSeenCutoff = nowMs - 7 * 24 * 60 * 60 * 1000;
                const expired: Array<{ id: string }> = [];
                for (const row of rows) {
                  if (
                    row.isActive &&
                    row.firstSeenAt.getTime() < firstSeenCutoff &&
                    row.lastSeenAt.getTime() < lastSeenCutoff
                  ) {
                    row.isActive = false;
                    expired.push({ id: row.id });
                  }
                }
                updateCalls.push({
                  set: values,
                  ids: expired.map((item) => item.id),
                  kind: "stale_expiry",
                });
                return expired;
              }),
            };
          }

          const targetedIds = extractTargetedRowIds(condition, knownIds);
          for (const row of rows) {
            if (!targetedIds.includes(row.id)) {
              continue;
            }
            if (values.isActive === false) {
              row.isActive = false;
            }
            if (values.lastVerifiedAt instanceof Date) {
              row.lastVerifiedAt = values.lastVerifiedAt;
            }
          }

          if (values.isActive === false) {
            updateCalls.push({
              set: values,
              ids: targetedIds,
              kind: "verified_dead",
            });
          } else {
            updateCalls.push({
              set: values,
              ids: targetedIds,
              kind: "verified_healthy",
            });
          }

          return Promise.resolve([]);
        }),
      })),
    })),
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          orderBy: vi.fn(() => ({
            limit: vi.fn(async (limitCount: number) => {
              const staleCutoff =
                Date.parse("2026-12-06T12:00:00Z") - 24 * 60 * 60 * 1000;
              return rows
                .filter(
                  (row) =>
                    row.isActive &&
                    (row.lastVerifiedAt === null ||
                      row.lastVerifiedAt.getTime() < staleCutoff),
                )
                .sort((a, b) => {
                  if (a.lastVerifiedAt === null && b.lastVerifiedAt === null) {
                    return 0;
                  }
                  if (a.lastVerifiedAt === null) {
                    return -1;
                  }
                  if (b.lastVerifiedAt === null) {
                    return 1;
                  }
                  return a.lastVerifiedAt.getTime() - b.lastVerifiedAt.getTime();
                })
                .slice(0, limitCount)
                .map((row) => ({
                  id: row.id,
                  canonicalUrl: row.canonicalUrl,
                }));
            }),
          })),
        })),
      })),
    })),
  };

  return {
    db: mockDb as unknown as Database,
    updateCalls,
    rows,
  };
}

describe("runLinkVerification", () => {
  it("expires unrefreshed stale jobs and updates checked active/dead/transient jobs", async () => {
    const now = new Date("2026-12-06T12:00:00Z");
    const daysAgo = (days: number) =>
      new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

    const { db, updateCalls, rows } = createMockDb([
      {
        id: "job-stale-expired",
        canonicalUrl: "https://company.com/jobs/stale",
        isActive: true,
        firstSeenAt: daysAgo(40),
        lastSeenAt: daysAgo(10),
        lastVerifiedAt: null,
      },
      {
        id: "job-live",
        canonicalUrl: "https://company.com/jobs/live",
        isActive: true,
        firstSeenAt: daysAgo(5),
        lastSeenAt: daysAgo(1),
        lastVerifiedAt: null,
      },
      {
        id: "job-dead",
        canonicalUrl: "https://company.com/jobs/dead",
        isActive: true,
        firstSeenAt: daysAgo(10),
        lastSeenAt: daysAgo(2),
        lastVerifiedAt: daysAgo(2),
      },
      {
        id: "job-transient",
        canonicalUrl: "https://company.com/jobs/flaky",
        isActive: true,
        firstSeenAt: daysAgo(3),
        lastSeenAt: daysAgo(1),
        lastVerifiedAt: null,
      },
      {
        id: "job-waf-403",
        canonicalUrl: "https://company.com/jobs/waf-protected",
        isActive: true,
        firstSeenAt: daysAgo(3),
        lastSeenAt: daysAgo(1),
        lastVerifiedAt: null,
      },
      {
        id: "job-recently-verified",
        canonicalUrl: "https://company.com/jobs/fresh-check",
        isActive: true,
        firstSeenAt: daysAgo(3),
        lastSeenAt: daysAgo(1),
        lastVerifiedAt: new Date(now.getTime() - 2 * 60 * 60 * 1000),
      },
    ]);

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const targetUrl = typeof input === "string" ? input : input.toString();
      if (targetUrl.endsWith("/live")) {
        return makeResponse(null, { status: 200, url: targetUrl });
      }
      if (targetUrl.endsWith("/dead")) {
        return makeResponse(null, { status: 404, url: targetUrl });
      }
      if (targetUrl.endsWith("/flaky")) {
        return makeResponse(null, { status: 502, url: targetUrl });
      }
      if (targetUrl.endsWith("/waf-protected")) {
        return makeResponse(null, { status: 403, url: targetUrl });
      }
      throw new Error(`Unexpected fetch URL: ${targetUrl}`);
    });

    const summary = await runLinkVerification({
      batchLimit: 150,
      staleHours: 24,
      db,
      fetchFn: fetchMock,
      now,
    });

    expect(summary).toEqual({
      checked: 4,
      deactivated: 2, // 1 stale expired + 1 HTTP 404
    });

    expect(rows.find((r) => r.id === "job-stale-expired")?.isActive).toBe(
      false,
    );
    expect(rows.find((r) => r.id === "job-waf-403")).toMatchObject({
      isActive: true,
      lastVerifiedAt: now,
    });
    expect(rows.find((r) => r.id === "job-transient")).toMatchObject({
      isActive: true,
      lastVerifiedAt: now,
    });
    expect(rows.find((r) => r.id === "job-dead")).toMatchObject({
      isActive: false,
      lastVerifiedAt: now,
    });

    expect(updateCalls.map((c) => c.kind)).toEqual([
      "stale_expiry",
      "verified_healthy",
      "verified_dead",
    ]);
    expect(updateCalls[1].ids).toEqual([
      "job-live",
      "job-transient",
      "job-waf-403",
    ]);
    expect(updateCalls[1].set).toEqual({ lastVerifiedAt: now });
    expect(updateCalls[2].ids).toEqual(["job-dead"]);
    expect(updateCalls[2].set).toEqual({
      isActive: false,
      lastVerifiedAt: now,
    });
  });

  it("advances the NULLS FIRST queue past persistent 403/transient_error jobs across batches", async () => {
    const now = new Date("2026-12-06T12:00:00Z");
    const daysAgo = (days: number) =>
      new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

    const { db, rows } = createMockDb([
      {
        id: "job-waf-1",
        canonicalUrl: "https://company.com/jobs/waf-1",
        isActive: true,
        firstSeenAt: daysAgo(2),
        lastSeenAt: daysAgo(1),
        lastVerifiedAt: null,
      },
      {
        id: "job-queued-next",
        canonicalUrl: "https://company.com/jobs/queued-next",
        isActive: true,
        firstSeenAt: daysAgo(2),
        lastSeenAt: daysAgo(1),
        lastVerifiedAt: null,
      },
    ]);

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const targetUrl = typeof input === "string" ? input : input.toString();
      if (targetUrl.endsWith("/waf-1")) {
        return makeResponse(null, { status: 403, url: targetUrl });
      }
      if (targetUrl.endsWith("/queued-next")) {
        return makeResponse(null, { status: 404, url: targetUrl });
      }
      throw new Error(`Unexpected fetch URL: ${targetUrl}`);
    });

    const firstRun = await runLinkVerification({
      batchLimit: 1,
      staleHours: 24,
      db,
      fetchFn: fetchMock,
      now,
    });
    expect(firstRun).toEqual({ checked: 1, deactivated: 0 });
    expect(rows.find((r) => r.id === "job-waf-1")).toMatchObject({
      isActive: true,
      lastVerifiedAt: now,
    });

    const secondRun = await runLinkVerification({
      batchLimit: 1,
      staleHours: 24,
      db,
      fetchFn: fetchMock,
      now,
    });
    expect(secondRun).toEqual({ checked: 1, deactivated: 1 });
    expect(rows.find((r) => r.id === "job-queued-next")).toMatchObject({
      isActive: false,
      lastVerifiedAt: now,
    });
  });
});
