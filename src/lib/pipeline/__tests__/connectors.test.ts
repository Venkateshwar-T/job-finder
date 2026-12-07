import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchWithTimeout, resetHostDelayTracker } from "../http";
import { getConnector } from "../connectors";
import {
  DEFAULT_HTML_BOARD_POLITE_DELAY_MS,
  isAllowedByRobotsTxt,
} from "../connectors/html-board";
import type { SourceRecord } from "../types";

function makeSource(
  connectorType: SourceRecord["connectorType"],
  config: Record<string, unknown>,
  name = "Test Source",
): SourceRecord {
  return {
    id: `source-${connectorType}`,
    name,
    connectorType,
    priorityTier: 1,
    config,
    isActive: true,
  };
}

function mockFetchOnce(body: unknown, init?: ResponseInit & { contentType?: string }) {
  const payload = typeof body === "string" ? body : JSON.stringify(body);
  const headers = new Headers(init?.headers);
  if (!headers.has("content-type")) {
    headers.set(
      "content-type",
      init?.contentType ??
        (typeof body === "string" ? "text/plain; charset=utf-8" : "application/json"),
    );
  }
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
    new Response(payload, {
      status: init?.status ?? 200,
      headers,
    }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  resetHostDelayTracker();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("fetchWithTimeout", () => {
  it("attaches a descriptive User-Agent and AbortSignal timeout", async () => {
    const fetchMock = mockFetchOnce({ ok: true });

    const response = await fetchWithTimeout("https://example.com/jobs.json", {
      timeoutMs: 5000,
    });

    expect(response.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0];
    const headers = new Headers(init?.headers);
    expect(headers.get("user-agent")).toMatch(/JobFinder/i);
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });
});

describe("source connectors", () => {
  it("parses Greenhouse ATS JSON jobs and decodes HTML content", async () => {
    const fetchMock = mockFetchOnce({
      jobs: [
        {
          id: 4201,
          title: "Senior Video Editor",
          absolute_url:
            "https://Boards.Greenhouse.IO/runwayml/jobs/4201/?utm_source=board&gh_jid=4201",
          updated_at: "2026-12-05T14:00:00Z",
          location: { name: "Remote - US" },
          content:
            "&lt;p&gt;Edit launch films with &lt;strong&gt;Runway Gen-3&lt;/strong&gt; and Premiere Pro.&lt;/p&gt;",
          company_name: "Runway",
        },
      ],
    });

    const connector = getConnector("greenhouse");
    const listings = await connector.fetchListings(
      makeSource("greenhouse", { boardToken: "runwayml" }, "Runway Greenhouse"),
    );

    expect(fetchMock).toHaveBeenCalledWith(
      "https://boards-api.greenhouse.io/v1/boards/runwayml/jobs?content=true",
      expect.any(Object),
    );
    expect(listings).toHaveLength(1);
    expect(listings[0]).toMatchObject({
      externalId: "4201",
      title: "Senior Video Editor",
      companyName: "Runway",
      applyUrl: "https://boards.greenhouse.io/runwayml/jobs/4201?gh_jid=4201",
      locationRaw: "Remote - US",
      workModeHint: "remote",
    });
    expect(listings[0].descriptionText).toContain("Edit launch films with Runway Gen-3 and Premiere Pro.");
    expect(listings[0].postedAt).toBeInstanceOf(Date);
  });

  it("parses Lever postings JSON including salary, commitment, and lists", async () => {
    mockFetchOnce([
      {
        id: "lever-99",
        text: "Social Media Manager",
        hostedUrl: "https://jobs.lever.co/heygen/lever-99?utm_medium=social",
        createdAt: 1764940800000,
        workplaceType: "hybrid",
        categories: {
          location: "Los Angeles, CA",
          commitment: "Full-time",
        },
        description: "<p>Lead short-form social growth.</p>",
        lists: [
          {
            text: "Requirements",
            content: "<li>3+ years TikTok &amp; Reels</li><li>HeyGen familiarity</li>",
          },
        ],
        salaryRange: {
          min: 85000,
          max: 110000,
          currency: "USD",
          interval: "per-year-salary",
        },
      },
    ]);

    const listings = await getConnector("lever").fetchListings(
      makeSource("lever", { company: "heygen", companyName: "HeyGen" }),
    );

    expect(listings).toHaveLength(1);
    expect(listings[0]).toMatchObject({
      externalId: "lever-99",
      title: "Social Media Manager",
      companyName: "HeyGen",
      applyUrl: "https://jobs.lever.co/heygen/lever-99",
      locationRaw: "Los Angeles, CA",
      workModeHint: "hybrid",
      employmentTypeHint: "full_time",
      salaryMinHint: 85000,
      salaryMaxHint: 110000,
      salaryCurrencyHint: "USD",
      salaryPeriodHint: "year",
    });
    expect(listings[0].descriptionText).toContain("Lead short-form social growth.");
    expect(listings[0].descriptionText).toContain("HeyGen familiarity");
    expect(listings[0].postedAt?.getTime()).toBe(1764940800000);
  });

  it("parses Ashby job board JSON", async () => {
    const fetchMock = mockFetchOnce({
      jobs: [
        {
          id: "ashby-1",
          title: "AI Content Creator",
          location: "Remote",
          isRemote: true,
          employmentType: "Contract",
          publishedAt: "2026-12-04T10:30:00.000Z",
          jobUrl: "https://jobs.ashbyhq.com/elevenlabs/ashby-1",
          descriptionHtml: "<p>Create voice and video demos using ElevenLabs and Kling.</p>",
        },
      ],
    });

    const listings = await getConnector("ashby").fetchListings(
      makeSource("ashby", { boardName: "elevenlabs", companyName: "ElevenLabs" }),
    );

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.ashbyhq.com/posting-api/job-board/elevenlabs?includeCompensation=true",
      expect.any(Object),
    );
    expect(listings).toHaveLength(1);
    expect(listings[0]).toMatchObject({
      externalId: "ashby-1",
      title: "AI Content Creator",
      companyName: "ElevenLabs",
      applyUrl: "https://jobs.ashbyhq.com/elevenlabs/ashby-1",
      locationRaw: "Remote",
      workModeHint: "remote",
      employmentTypeHint: "contract",
    });
    expect(listings[0].descriptionText).toContain("ElevenLabs and Kling");
  });

  it("parses RemoteOK JSON and skips the metadata element at index 0 and invalid URLs", async () => {
    mockFetchOnce([
      {
        legal: "Remote OK API Terms of Service",
        last_updated: 1764940800,
      },
      {
        id: "101",
        epoch: 1764940800,
        company: "CreatorLab",
        company_logo: "https://remoteok.com/assets/logo.png",
        position: "Short-Form Video Editor",
        tags: ["video", "ai"],
        location: "Worldwide",
        salary_min: 60000,
        salary_max: 80000,
        description: "<p>Cut Reels and YouTube Shorts with CapCut and Runway.</p>",
        apply_url: "/remote-jobs/remote-video-editor-101?ref=remoteok",
      },
      {
        id: "102",
        company: "BrokenLinkCo",
        position: "Photographer",
        description: "<p>Invalid url should be skipped cleanly.</p>",
        url: "javascript:void(0)",
      },
    ]);

    const listings = await getConnector("remoteok").fetchListings(
      makeSource("remoteok", {}),
    );

    expect(listings).toHaveLength(1);
    expect(listings[0]).toMatchObject({
      externalId: "101",
      title: "Short-Form Video Editor",
      companyName: "CreatorLab",
      companyLogoUrl: "https://remoteok.com/assets/logo.png",
      applyUrl: "https://remoteok.com/remote-jobs/remote-video-editor-101",
      locationRaw: "Worldwide",
      workModeHint: "remote",
      salaryMinHint: 60000,
      salaryMaxHint: 80000,
      salaryCurrencyHint: "USD",
      salaryPeriodHint: "year",
      tags: ["video", "ai"],
    });
  });

  it("parses We Work Remotely RSS feed and extracts company name from title", async () => {
    const wwrRss = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0">
        <channel>
          <title>We Work Remotely: Design Jobs</title>
          <item>
            <title>FrameFlow Studio: Motion Designer</title>
            <region>Anywhere in the World</region>
            <type>Full-Time</type>
            <category>Design</category>
            <pubDate>Sat, 05 Dec 2026 12:00:00 GMT</pubDate>
            <guid>https://weworkremotely.com/remote-jobs/frameflow-motion-designer</guid>
            <link>https://weworkremotely.com/remote-jobs/frameflow-motion-designer?utm_source=rss</link>
            <description><![CDATA[<p>Design kinetic typography and AI-assisted motion graphics in After Effects and Runway.</p>]]></description>
          </item>
        </channel>
      </rss>`;

    mockFetchOnce(wwrRss, { contentType: "application/rss+xml" });

    const listings = await getConnector("weworkremotely").fetchListings(
      makeSource("weworkremotely", {
        feedUrl: "https://weworkremotely.com/categories/remote-design-jobs.rss",
      }),
    );

    expect(listings).toHaveLength(1);
    expect(listings[0]).toMatchObject({
      title: "Motion Designer",
      companyName: "FrameFlow Studio",
      applyUrl: "https://weworkremotely.com/remote-jobs/frameflow-motion-designer",
      locationRaw: "Anywhere in the World",
      workModeHint: "remote",
      employmentTypeHint: "full_time",
    });
    expect(listings[0].descriptionText).toContain("After Effects and Runway");
  });

  it("parses Remotive public JSON API", async () => {
    mockFetchOnce({
      jobs: [
        {
          id: 778,
          url: "https://remotive.com/remote-jobs/marketing/social-media-strategist-778?utm_source=api",
          title: "Social Media Strategist",
          company_name: "PixelPulse",
          company_logo_url: "https://remotive.com/logo/pixelpulse.png",
          category: "Marketing",
          tags: ["social", "content"],
          job_type: "full_time",
          publication_date: "2026-12-05T08:00:00",
          candidate_required_location: "USA Only",
          description: "<p>Grow TikTok and Reels with Descript and Midjourney.</p>",
        },
      ],
    });

    const listings = await getConnector("remotive").fetchListings(
      makeSource("remotive", { category: "marketing" }),
    );

    expect(listings).toHaveLength(1);
    expect(listings[0]).toMatchObject({
      externalId: "778",
      title: "Social Media Strategist",
      companyName: "PixelPulse",
      companyLogoUrl: "https://remotive.com/logo/pixelpulse.png",
      applyUrl: "https://remotive.com/remote-jobs/marketing/social-media-strategist-778",
      locationRaw: "USA Only",
      workModeHint: "remote",
      employmentTypeHint: "full_time",
    });
    expect(listings[0].tags).toEqual(
      expect.arrayContaining(["social", "content", "Marketing"]),
    );
  });

  it("parses Jobicy public JSON API and handles XML RSS fallback", async () => {
    mockFetchOnce({
      jobs: [
        {
          id: 551,
          url: "https://jobicy.com/jobs/551-youtube-video-editor",
          jobTitle: "YouTube Video Editor",
          companyName: "CreatorOps",
          companyLogo: "https://jobicy.com/logos/creatorops.png",
          jobGeo: "Europe",
          jobType: ["contract"],
          jobDescription: "<p>Edit weekly documentary essays using Premiere and Kling.</p>",
          pubDate: "2026-12-05 09:00:00",
          annualSalaryMin: "48000",
          annualSalaryMax: "65000",
          salaryCurrency: "EUR",
        },
      ],
    });

    const listings = await getConnector("jobicy").fetchListings(
      makeSource("jobicy", { tag: "video" }),
    );

    expect(listings).toHaveLength(1);
    expect(listings[0]).toMatchObject({
      externalId: "551",
      title: "YouTube Video Editor",
      companyName: "CreatorOps",
      companyLogoUrl: "https://jobicy.com/logos/creatorops.png",
      applyUrl: "https://jobicy.com/jobs/551-youtube-video-editor",
      locationRaw: "Europe",
      workModeHint: "remote",
      employmentTypeHint: "contract",
      salaryMinHint: 48000,
      salaryMaxHint: 65000,
      salaryCurrencyHint: "EUR",
      salaryPeriodHint: "year",
    });

    const geoFetchMock = mockFetchOnce({ jobs: [] });
    await getConnector("jobicy").fetchListings(
      makeSource("jobicy", { tag: "marketing", geo: "india" }),
    );
    expect(geoFetchMock).toHaveBeenCalledWith(
      "https://jobicy.com/api/v2/remote-jobs?tag=marketing&geo=india",
      expect.any(Object),
    );

    const jobicyRss = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0">
        <channel>
          <title>Jobicy Jobs</title>
          <item>
            <title>AI Video Specialist</title>
            <company>ClipCraft</company>
            <link>https://jobicy.com/jobs/552-ai-video-specialist</link>
            <description><![CDATA[<p>Generate clips with Sora and Descript.</p>]]></description>
          </item>
        </channel>
      </rss>`;
    mockFetchOnce(jobicyRss, { contentType: "application/rss+xml" });

    const rssListings = await getConnector("jobicy").fetchListings(
      makeSource("jobicy", { feedUrl: "https://jobicy.com/?feed=job_feed" }),
    );
    expect(rssListings).toHaveLength(1);
    expect(rssListings[0]).toMatchObject({
      title: "AI Video Specialist",
      companyName: "ClipCraft",
      workModeHint: "remote",
    });
    expect(rssListings[0].descriptionText).toContain("Sora and Descript");

    mockFetchOnce(
      "<!DOCTYPE html><html><head><title>Just a moment...</title></head><body>Cloudflare WAF</body></html>",
      { status: 200, contentType: "text/html" },
    );

    await expect(
      getConnector("jobicy").fetchListings(
        makeSource("jobicy", { tag: "video" }, "Jobicy Video"),
      ),
    ).rejects.toThrow(/HTML/i);

    mockFetchOnce("<html><body>Access Denied</body></html>", {
      status: 200,
      contentType: "text/html",
    });

    await expect(
      getConnector("jobicy").fetchListings(
        makeSource("jobicy", { tag: "video" }, "Jobicy Video"),
      ),
    ).rejects.toThrow(/HTML/i);
  });

  it("parses both generic RSS 2.0 and Atom 1.0 feeds with relative links", async () => {
    const rss2Feed = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/">
        <channel>
          <title>Agency Creative Careers</title>
          <link>https://agency.example.com/careers</link>
          <item>
            <guid>job-rss-1</guid>
            <title>UGC Content Creator</title>
            <dc:creator>Agency Creative</dc:creator>
            <link>/jobs/ugc-creator/?utm_source=rss</link>
            <pubDate>Fri, 05 Dec 2026 15:00:00 GMT</pubDate>
            <description><![CDATA[<p>Film short-form UGC ads and edit in CapCut.</p>]]></description>
          </item>
        </channel>
      </rss>`;

    mockFetchOnce(rss2Feed, { contentType: "application/rss+xml" });

    const rssListings = await getConnector("rss").fetchListings(
      makeSource("rss", {
        feedUrl: "https://agency.example.com/careers/feed.xml",
      }),
    );

    expect(rssListings).toHaveLength(1);
    expect(rssListings[0]).toMatchObject({
      externalId: "job-rss-1",
      title: "UGC Content Creator",
      companyName: "Agency Creative",
      applyUrl: "https://agency.example.com/jobs/ugc-creator",
    });
    expect(rssListings[0].descriptionText).toContain("edit in CapCut");

    const atomFeed = `<?xml version="1.0" encoding="utf-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <title>Moonlight Studio Careers</title>
        <entry>
          <id>tag:moonlight.studio,2026:photo-1</id>
          <title>Product Photographer</title>
          <link rel="alternate" href="/careers/product-photographer?utm_campaign=feed" />
          <updated>2026-12-06T01:00:00Z</updated>
          <author><name>Moonlight Studio</name></author>
          <content type="html">&lt;p&gt;Shoot commercial product sets and retouch in Photoshop &amp;amp; Firefly.&lt;/p&gt;</content>
        </entry>
      </feed>`;

    mockFetchOnce(atomFeed, { contentType: "application/atom+xml" });

    const listings = await getConnector("rss").fetchListings(
      makeSource("rss", {
        feedUrl: "https://moonlight.studio/careers/atom.xml",
      }),
    );

    expect(listings).toHaveLength(1);
    expect(listings[0]).toMatchObject({
      externalId: "tag:moonlight.studio,2026:photo-1",
      title: "Product Photographer",
      companyName: "Moonlight Studio",
      applyUrl: "https://moonlight.studio/careers/product-photographer",
    });
    expect(listings[0].descriptionText).toContain("Photoshop & Firefly");
  });

  it("parses html_board selector configs with relative URLs, checks robots.txt by default, and enforces non-zero default polite delay", async () => {
    const html = `
      <html>
        <body>
          <ul class="job-list">
            <li class="job-card">
              <a class="job-link" href="/jobs/ai-video-producer?source=board">
                <h3 class="job-title">AI Video Producer</h3>
              </a>
              <span class="company">Nova Media</span>
              <span class="location">Remote - Global</span>
              <time class="posted" datetime="2026-12-05T10:00:00Z">Dec 5</time>
              <div class="desc">Produce branded spots with Runway, Sora, and ElevenLabs.</div>
            </li>
            <li class="job-card">
              <a class="job-link" href="javascript:void(0)">
                <h3 class="job-title">Broken Listing</h3>
              </a>
              <span class="company">Nova Media</span>
              <div class="desc">Should be skipped due to invalid URL.</div>
            </li>
          </ul>
        </body>
      </html>`;

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response("User-agent: *\nAllow: /jobs\n", { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(html, {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const listings = await getConnector("html_board").fetchListings(
      makeSource("html_board", {
        boardUrl: "https://creativeboard.example.com/jobs",
        politeDelayMs: 0,
        selectors: {
          listing: ".job-card",
          title: ".job-title",
          link: "a.job-link",
          company: ".company",
          location: ".location",
          description: ".desc",
          postedAt: "time.posted",
        },
      }),
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://creativeboard.example.com/robots.txt",
    );
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      "https://creativeboard.example.com/jobs",
    );
    expect(listings).toHaveLength(1);
    expect(listings[0]).toMatchObject({
      title: "AI Video Producer",
      companyName: "Nova Media",
      applyUrl: "https://creativeboard.example.com/jobs/ai-video-producer",
      locationRaw: "Remote - Global",
      workModeHint: "remote",
    });
    expect(listings[0].descriptionText).toContain("Runway, Sora, and ElevenLabs");
    expect(listings[0].postedAt?.toISOString()).toBe("2026-12-05T10:00:00.000Z");

    const robots = `
      User-agent: *
      Disallow: /private-board
      Allow: /jobs
    `;
    expect(isAllowedByRobotsTxt(robots, "/jobs")).toBe(true);
    expect(isAllowedByRobotsTxt(robots, "/private-board/list")).toBe(false);

    // Disallows blocked paths by default even when checkRobotsTxt is omitted from config
    const robotsFetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response("User-agent: *\nDisallow: /private-board\n", { status: 200 }),
      );
    vi.stubGlobal("fetch", robotsFetchMock);

    const blockedListings = await getConnector("html_board").fetchListings(
      makeSource("html_board", {
        boardUrl: "https://creativeboard.example.com/private-board",
        politeDelayMs: 0,
        selectors: {
          listing: ".job-card",
          title: ".job-title",
          link: "a.job-link",
        },
      }),
    );
    expect(blockedListings).toEqual([]);
    expect(robotsFetchMock).toHaveBeenCalledTimes(1);
    expect(robotsFetchMock.mock.calls[0]?.[0]).toBe(
      "https://creativeboard.example.com/robots.txt",
    );

    // Default politeDelayMs is non-zero and spaces consecutive same-host fetches
    expect(DEFAULT_HTML_BOARD_POLITE_DELAY_MS).toBeGreaterThan(0);
    resetHostDelayTracker();
    const callTimestamps: number[] = [];
    const throttledFetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => {
        callTimestamps.push(Date.now());
        if (callTimestamps.length === 1) {
          return new Response("User-agent: *\nAllow: /jobs\n", { status: 200 });
        }
        return new Response(html, {
          status: 200,
          headers: { "content-type": "text/html" },
        });
      });
    vi.stubGlobal("fetch", throttledFetchMock);

    const throttledListings = await getConnector("html_board").fetchListings(
      makeSource("html_board", {
        boardUrl: "https://throttledboard.example.com/jobs",
        selectors: {
          listing: ".job-card",
          title: ".job-title",
          link: "a.job-link",
        },
      }),
    );
    expect(throttledListings).toHaveLength(1);
    expect(callTimestamps).toHaveLength(2);
    expect(callTimestamps[1] - callTimestamps[0]).toBeGreaterThanOrEqual(
      DEFAULT_HTML_BOARD_POLITE_DELAY_MS - 50,
    );
  });

  it("parses Himalayas API jobs and forces remote workModeHint", async () => {
    const fetchMock = mockFetchOnce({
      jobs: [
        {
          guid: "himalayas-901",
          title: "AI Video & Reels Editor",
          excerpt: "Create high-retention Reels with Runway and CapCut.",
          companyName: "ReelCraft",
          companyLogo: "https://himalayas.app/logos/reelcraft.png",
          employmentType: "Full Time",
          minSalary: 1200000,
          maxSalary: 1800000,
          salaryPeriod: "year",
          currency: "inr",
          locationRestrictions: ["India", "APAC"],
          categories: ["Video Editing", "Social Media"],
          description: "<p>Lead short-form video campaigns across Instagram and YouTube Shorts.</p>",
          pubDate: "2026-12-06T09:00:00Z",
          applicationLink: "https://himalayas.app/jobs/reelcraft/ai-video-reels-editor",
        },
      ],
    });

    const listings = await getConnector("himalayas").fetchListings(
      makeSource("himalayas", { limit: 40 }, "Himalayas Remote"),
    );

    expect(fetchMock).toHaveBeenCalledWith(
      "https://himalayas.app/jobs/api?limit=40",
      expect.any(Object),
    );
    expect(listings).toHaveLength(1);
    expect(listings[0]).toMatchObject({
      externalId: "himalayas-901",
      title: "AI Video & Reels Editor",
      companyName: "ReelCraft",
      locationRaw: "India, APAC",
      workModeHint: "remote",
      employmentTypeHint: "full_time",
      salaryMinHint: 1200000,
      salaryMaxHint: 1800000,
      salaryCurrencyHint: "INR",
      salaryPeriodHint: "year",
    });

    const pagedFetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            jobs: [
              {
                guid: "page-1-a",
                title: "Video Editor 1",
                applicationLink: "https://himalayas.app/jobs/1",
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            jobs: [
              {
                guid: "page-1-a",
                title: "Duplicate On Page 2",
                applicationLink: "https://himalayas.app/jobs/1",
              },
              {
                guid: "page-2-b",
                title: "Reels Editor 2",
                applicationLink: "https://himalayas.app/jobs/2",
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ jobs: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", pagedFetchMock);

    const pagedListings = await getConnector("himalayas").fetchListings(
      makeSource("himalayas", {
        feedUrl: "https://himalayas.app/jobs/api/search?q=reels",
        maxPages: 4,
      }),
    );

    expect(pagedFetchMock).toHaveBeenCalledTimes(3);
    expect(pagedFetchMock.mock.calls[0]?.[0]).toBe(
      "https://himalayas.app/jobs/api/search?q=reels&page=1",
    );
    expect(pagedFetchMock.mock.calls[1]?.[0]).toBe(
      "https://himalayas.app/jobs/api/search?q=reels&page=2",
    );
    expect(pagedFetchMock.mock.calls[2]?.[0]).toBe(
      "https://himalayas.app/jobs/api/search?q=reels&page=3",
    );
    expect(pagedListings.map((l) => l.title)).toEqual([
      "Video Editor 1",
      "Reels Editor 2",
    ]);
  });

  it("throws a descriptive error when an upstream feed returns a non-OK HTTP status", async () => {
    mockFetchOnce("Not Found", { status: 404, statusText: "Not Found" });

    await expect(
      getConnector("greenhouse").fetchListings(
        makeSource("greenhouse", { boardToken: "missing-board" }),
      ),
    ).rejects.toThrow(/HTTP 404/);
  });
});
