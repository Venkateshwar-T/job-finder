import { afterEach, describe, expect, it, vi } from "vitest";
import { serpapiConnector, parseRelativePostedAt } from "../connectors/serpapi";
import { jsearchConnector } from "../connectors/jsearch";
import type { SourceRecord } from "../types";

function makeSource(
  connectorType: SourceRecord["connectorType"],
  config: Record<string, unknown>,
  name = "Test Source",
): SourceRecord {
  return {
    id: "src-test",
    name,
    connectorType,
    priorityTier: 2,
    config,
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("parseRelativePostedAt", () => {
  const now = new Date("2026-12-28T12:00:00Z");

  it("parses relative Google Jobs strings accurately", () => {
    expect(parseRelativePostedAt("just posted", now)?.toISOString()).toBe(
      now.toISOString(),
    );
    expect(parseRelativePostedAt("yesterday", now)?.toISOString()).toBe(
      new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString(),
    );
    expect(parseRelativePostedAt("3 hours ago", now)?.toISOString()).toBe(
      new Date(now.getTime() - 3 * 60 * 60 * 1000).toISOString(),
    );
    expect(parseRelativePostedAt("5 days ago", now)?.toISOString()).toBe(
      new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000).toISOString(),
    );
    expect(parseRelativePostedAt("2 weeks ago", now)?.toISOString()).toBe(
      new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000).toISOString(),
    );
    expect(parseRelativePostedAt("1 month ago", now)?.toISOString()).toBe(
      new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString(),
    );
    expect(parseRelativePostedAt(undefined, now)).toBeNull();
  });
});

describe("serpapiConnector", () => {
  it("throws a clear error when SERPAPI_API_KEY is missing", async () => {
    vi.stubEnv("SERPAPI_API_KEY", "");
    await expect(
      serpapiConnector.fetchListings(
        makeSource("serpapi", { query: '"AI video editor" remote' }),
      ),
    ).rejects.toThrow(/SERPAPI_API_KEY/);
  });

  it("sends google_jobs params, prefers direct non-aggregator apply_options, and maps salary + remote hint", async () => {
    vi.stubEnv("SERPAPI_API_KEY", "test-serp-key");
    const fetchSpy = vi.fn(async (input: string | URL) => {
      const url = new URL(String(input));
      expect(url.origin + url.pathname).toBe("https://serpapi.com/search.json");
      expect(url.searchParams.get("engine")).toBe("google_jobs");
      expect(url.searchParams.get("q")).toBe('"AI video editor" remote India');
      expect(url.searchParams.get("gl")).toBe("in");
      expect(url.searchParams.get("ltype")).toBe("1");
      expect(url.searchParams.get("api_key")).toBe("test-serp-key");

      return new Response(
        JSON.stringify({
          jobs_results: [
            {
              job_id: "serp-1",
              title: "AI Video Editor",
              company_name: "ReelCraft",
              location: "Anywhere",
              via: "via LinkedIn",
              thumbnail: "https://cdn.example.com/logo.png",
              description: "Edit Reels with Runway Gen-3 and Premiere Pro.",
              detected_extensions: {
                posted_at: "2 days ago",
                schedule_type: "Full-time",
                salary: "₹8L–₹12L a year",
                work_from_home: true,
              },
              apply_options: [
                { title: "LinkedIn", link: "https://www.linkedin.com/jobs/view/123" },
                { title: "ReelCraft Careers", link: "https://careers.reelcraft.io/jobs/42" },
              ],
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetchSpy);

    const listings = await serpapiConnector.fetchListings(
      makeSource("serpapi", {
        query: '"AI video editor" remote India',
        gl: "in",
        ltype: "1",
        hl: "en",
      }),
    );

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(listings).toHaveLength(1);
    expect(listings[0]).toMatchObject({
      externalId: "serp-1",
      title: "AI Video Editor",
      companyName: "ReelCraft",
      applyUrl: "https://careers.reelcraft.io/jobs/42",
      companyLogoUrl: "https://cdn.example.com/logo.png",
      workModeHint: "remote",
      employmentTypeHint: "full_time",
      salaryMinHint: 800_000,
      salaryMaxHint: 1_200_000,
      salaryCurrencyHint: "INR",
      salaryPeriodHint: "year",
      tags: ["LinkedIn"],
    });
    expect(listings[0].postedAt).toBeInstanceOf(Date);
  });
});

describe("jsearchConnector", () => {
  it("throws a clear error when RAPIDAPI_KEY is missing", async () => {
    vi.stubEnv("RAPIDAPI_KEY", "");
    await expect(
      jsearchConnector.fetchListings(
        makeSource("jsearch", { query: "AI video editor" }),
      ),
    ).rejects.toThrow(/RAPIDAPI_KEY/);
  });

  it("sends RapidAPI headers + query params and prefers is_direct apply_link", async () => {
    vi.stubEnv("RAPIDAPI_KEY", "test-rapid-key");
    const fetchSpy = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      expect(url.origin + url.pathname).toBe("https://jsearch.p.rapidapi.com/search-v2");
      expect(url.searchParams.get("query")).toBe("video editor");
      expect(url.searchParams.get("remote_jobs_only")).toBe("true");
      expect(url.searchParams.get("date_posted")).toBe("month");
      expect(url.searchParams.get("country")).toBe("in");
      expect(url.searchParams.get("num_pages")).toBe("1");

      const headers = new Headers(init?.headers);
      expect(headers.get("x-rapidapi-key")).toBe("test-rapid-key");
      expect(headers.get("x-rapidapi-host")).toBe("jsearch.p.rapidapi.com");

      return new Response(
        JSON.stringify({
          status: "OK",
          data: {
            jobs: [
            {
              job_id: "js-1",
              job_title: "Short-Form Video Editor",
              employer_name: "WaveMedia",
              employer_website: "https://wavemedia.example.com",
              employer_logo: "https://wavemedia.example.com/logo.png",
              job_employment_type: "CONTRACTOR",
              job_is_remote: true,
              job_city: "Bengaluru",
              job_country: "IN",
              job_publisher: "Indeed",
              job_apply_link: "https://indeed.com/viewjob?jk=abc",
              apply_options: [
                {
                  publisher: "Indeed",
                  apply_link: "https://indeed.com/viewjob?jk=abc",
                  is_direct: false,
                },
                {
                  publisher: "WaveMedia",
                  apply_link: "https://wavemedia.example.com/careers/editor",
                  is_direct: true,
                },
              ],
              job_min_salary: 50_000,
              job_max_salary: 80_000,
              job_salary_currency: "inr",
              job_salary_period: "MONTH",
              job_posted_at_datetime_utc: "2026-12-26T10:00:00.000Z",
              job_description: "<p>Edit YouTube Shorts with CapCut &amp; Runway.</p>",
            },
            ],
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetchSpy);

    const listings = await jsearchConnector.fetchListings(
      makeSource("jsearch", {
        query: "video editor",
        country: "IN",
        remoteOnly: true,
        datePosted: "month",
        numPages: 1,
      }),
    );

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(listings).toHaveLength(1);
    expect(listings[0]).toMatchObject({
      externalId: "js-1",
      title: "Short-Form Video Editor",
      companyName: "WaveMedia",
      companyWebsite: "https://wavemedia.example.com/",
      companyLogoUrl: "https://wavemedia.example.com/logo.png",
      applyUrl: "https://wavemedia.example.com/careers/editor",
      locationRaw: "Remote (Bengaluru, IN)",
      workModeHint: "remote",
      employmentTypeHint: "contract",
      salaryMinHint: 50_000,
      salaryMaxHint: 80_000,
      salaryCurrencyHint: "INR",
      salaryPeriodHint: "month",
      descriptionText: "Edit YouTube Shorts with CapCut & Runway.",
      tags: ["Indeed"],
    });
    expect(listings[0].postedAt?.toISOString()).toBe("2026-12-26T10:00:00.000Z");
  });
});
