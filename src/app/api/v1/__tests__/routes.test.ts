import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicJobDetail, PublicJobSummary, PublicMeta } from "@/db/queries";

const {
  mockQueryPublicJobs,
  mockGetPublicJobById,
  mockGetPublicMeta,
  mockGetDb,
} = vi.hoisted(() => ({
  mockQueryPublicJobs: vi.fn(),
  mockGetPublicJobById: vi.fn(),
  mockGetPublicMeta: vi.fn(),
  mockGetDb: vi.fn(),
}));

vi.mock("@/db/queries", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/db/queries")>();
  return {
    ...actual,
    queryPublicJobs: mockQueryPublicJobs,
    getPublicJobById: mockGetPublicJobById,
    getPublicMeta: mockGetPublicMeta,
  };
});

vi.mock("@/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/db")>();
  return {
    ...actual,
    getDb: mockGetDb,
  };
});

import {
  GET as getJobs,
  OPTIONS as optionsJobs,
} from "../jobs/route";
import {
  GET as getJobById,
  OPTIONS as optionsJobById,
} from "../jobs/[id]/route";
import {
  GET as getMeta,
  OPTIONS as optionsMeta,
} from "../meta/route";
import {
  GET as getHealth,
  OPTIONS as optionsHealth,
} from "../health/route";

const VALID_JOB_ID = "11111111-1111-1111-1111-111111111111";

const SAMPLE_SUMMARY: PublicJobSummary = {
  id: VALID_JOB_ID,
  title: "Senior Video Editor",
  companyName: "Studio X",
  companyWebsite: "https://studiox.ai",
  companyLogoUrl: null,
  location: "Remote - Global",
  workMode: "remote",
  regionTags: ["global"],
  employmentType: "full_time",
  roleCategory: "video_editor",
  aiTools: ["Runway", "Kling"],
  aiMentionSource: "description_only",
  experienceLevel: "senior",
  salary: {
    min: 90000,
    max: 120000,
    currency: "USD",
    period: "year",
  },
  requirements: ["3+ years Premiere", "Runway Gen-3"],
  summary: "Edit short-form AI-assisted video.",
  applyUrl: "https://boards.greenhouse.io/studiox/jobs/42",
  postedAt: new Date("2026-12-06T12:00:00.000Z"),
  firstSeenAt: new Date("2026-12-06T12:05:00.000Z"),
  rankScore: 96.4,
};

const SAMPLE_DETAIL: PublicJobDetail = {
  ...SAMPLE_SUMMARY,
  descriptionText: "Full job description mentioning Runway and Kling.",
};

const SAMPLE_META: PublicMeta = {
  totalActive: 42,
  hiddenAiCount: 15,
  indiaCount: 9,
  roleCategories: {
    video_editor: 20,
    ai_video_editor: 12,
    content_creator: 10,
  },
  workModes: {
    remote: 30,
    hybrid: 12,
  },
  employmentTypes: {
    full_time: 28,
    contract: 14,
  },
  topAiTools: [
    { value: "Runway", count: 18 },
    { value: "Kling", count: 9 },
  ],
};

function expectCorsHeaders(response: Response): void {
  expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
  expect(response.headers.get("Access-Control-Allow-Methods")).toBe("GET, OPTIONS");
  expect(response.headers.get("Access-Control-Allow-Headers")).toBe("Content-Type");
}

function assertNoInternalFields(payload: unknown): void {
  const serialized = JSON.stringify(payload);
  expect(serialized).not.toContain("sourceId");
  expect(serialized).not.toContain("sourcePriority");
  expect(serialized).not.toContain("fingerprint");
  expect(serialized).not.toContain("contentHash");
}

describe("public /api/v1 REST endpoints", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("GET /api/v1/jobs", () => {
    it("forwards normalized filters and returns { items, nextCursor } without internal fields", async () => {
      mockQueryPublicJobs.mockResolvedValueOnce({
        jobs: [SAMPLE_SUMMARY],
        nextCursor: "eyJvZmZzZXQiOjEwfQ",
      });

      const request = new NextRequest(
        "http://localhost:3000/api/v1/jobs?category=video_editor&hiddenAiOnly=true&sort=fresh&limit=10",
      );
      const response = await getJobs(request);

      expect(response.status).toBe(200);
      expectCorsHeaders(response);

      expect(mockQueryPublicJobs).toHaveBeenCalledTimes(1);
      expect(mockQueryPublicJobs).toHaveBeenCalledWith(
        expect.objectContaining({
          category: ["video_editor"],
          hiddenAiOnly: true,
          sort: "fresh",
          limit: 10,
        }),
      );

      const body = (await response.json()) as {
        items: PublicJobSummary[];
        nextCursor: string | null;
      };
      expect(body.nextCursor).toBe("eyJvZmZzZXQiOjEwfQ");
      expect(body.items).toHaveLength(1);
      expect(body.items[0]?.id).toBe(VALID_JOB_ID);
      expect(body.items[0]?.applyUrl).toBe(SAMPLE_SUMMARY.applyUrl);
      assertNoInternalFields(body);
    });

    it("supports multi-value csv/repeated filters, search, boolean flags, and valid cursor", async () => {
      mockQueryPublicJobs.mockResolvedValueOnce({
        jobs: [],
        nextCursor: null,
      });

      const validCursor = Buffer.from(JSON.stringify({ offset: 20 }), "utf8").toString(
        "base64url",
      );
      const request = new NextRequest(
        `http://localhost:3000/api/v1/jobs?q=%20runway%20&category=video_editor,ai_video_editor&workMode=remote&workMode=hybrid&employmentType=full_time&experienceLevel=senior&region=india&aiOnly=true&hasSalary=false&aiTool=Runway&postedWithin=14d&cursor=${validCursor}`,
      );
      const response = await getJobs(request);

      expect(response.status).toBe(200);
      expect(mockQueryPublicJobs).toHaveBeenCalledWith({
        q: "runway",
        category: ["video_editor", "ai_video_editor"],
        workMode: ["remote", "hybrid"],
        employmentType: ["full_time"],
        experienceLevel: ["senior"],
        region: "india",
        aiOnly: true,
        hasSalary: false,
        aiTool: "Runway",
        postedWithin: "14d",
        cursor: validCursor,
      });
    });

    it("strips internal fields even if query layer leaks unexpected properties", async () => {
      mockQueryPublicJobs.mockResolvedValueOnce({
        jobs: [
          {
            ...SAMPLE_SUMMARY,
            sourceId: "secret-source",
            sourcePriority: 1,
            fingerprint: "secret-fp",
            contentHash: "secret-hash",
          } as unknown as PublicJobSummary,
        ],
        nextCursor: null,
      });

      const response = await getJobs(new NextRequest("http://localhost:3000/api/v1/jobs"));
      expect(response.status).toBe(200);
      const body = await response.json();
      assertNoInternalFields(body);
    });

    it.each([
      ["limit=999", "limit exceeding max"],
      ["limit=0", "zero limit"],
      ["limit=-5", "negative limit"],
      ["limit=abc", "non-numeric limit"],
      ["limit=10.5", "non-integer limit"],
      ["sort=invalid", "invalid sort enum"],
      ["postedWithin=bad", "invalid postedWithin enum"],
      ["category=invalid_role", "invalid category token"],
      ["category=video_editor,bogus", "partially invalid category csv"],
      ["workMode=telepathic", "invalid workMode token"],
      ["employmentType=intern", "invalid employmentType token"],
      ["experienceLevel=executive", "invalid experienceLevel token"],
      ["region=mars", "invalid region enum"],
      ["aiOnly=maybe", "invalid aiOnly boolean"],
      ["hiddenAiOnly=1", "invalid hiddenAiOnly boolean"],
      ["hasSalary=yes", "invalid hasSalary boolean"],
      ["cursor=not-valid-base64!", "malformed cursor characters"],
      ["cursor=e30", "cursor JSON missing offset"],
      ["cursor=eyJvZmZzZXQiOjFlMjV9", "cursor offset exceeding max"],
    ])("returns 400 for %s (%s)", async (query) => {
      const request = new NextRequest(`http://localhost:3000/api/v1/jobs?${query}`);
      const response = await getJobs(request);

      expect(response.status).toBe(400);
      expectCorsHeaders(response);
      expect(mockQueryPublicJobs).not.toHaveBeenCalled();

      const body = (await response.json()) as { error?: unknown };
      expect(typeof body.error).toBe("string");
    });
  });

  describe("GET /api/v1/jobs/[id]", () => {
    it("returns 400 on malformed UUID without calling DB", async () => {
      const response = await getJobById(
        new NextRequest("http://localhost:3000/api/v1/jobs/not-a-uuid"),
        { params: Promise.resolve({ id: "not-a-uuid" }) },
      );

      expect(response.status).toBe(400);
      expectCorsHeaders(response);
      expect(mockGetPublicJobById).not.toHaveBeenCalled();
      const body = (await response.json()) as { error?: unknown };
      expect(typeof body.error).toBe("string");
    });

    it("returns 404 when job is missing or inactive", async () => {
      mockGetPublicJobById.mockResolvedValueOnce(null);

      const response = await getJobById(
        new NextRequest(`http://localhost:3000/api/v1/jobs/${VALID_JOB_ID}`),
        { params: Promise.resolve({ id: VALID_JOB_ID }) },
      );

      expect(response.status).toBe(404);
      expectCorsHeaders(response);
      expect(mockGetPublicJobById).toHaveBeenCalledWith(VALID_JOB_ID);
      const body = (await response.json()) as { error?: unknown };
      expect(body.error).toBe("Job not found");
    });

    it("returns 200 with descriptionText and applyUrl when job is active", async () => {
      mockGetPublicJobById.mockResolvedValueOnce(SAMPLE_DETAIL);

      const response = await getJobById(
        new NextRequest(`http://localhost:3000/api/v1/jobs/${VALID_JOB_ID}`),
        { params: Promise.resolve({ id: VALID_JOB_ID }) },
      );

      expect(response.status).toBe(200);
      expectCorsHeaders(response);
      expect(mockGetPublicJobById).toHaveBeenCalledWith(VALID_JOB_ID);

      const body = (await response.json()) as PublicJobDetail;
      expect(body.id).toBe(VALID_JOB_ID);
      expect(body.descriptionText).toBe(SAMPLE_DETAIL.descriptionText);
      expect(body.applyUrl).toBe(SAMPLE_DETAIL.applyUrl);
      assertNoInternalFields(body);
    });
  });

  describe("GET /api/v1/meta", () => {
    it("returns public meta counts, CORS headers, and Cache-Control", async () => {
      mockGetPublicMeta.mockResolvedValueOnce(SAMPLE_META);

      const response = await getMeta();

      expect(response.status).toBe(200);
      expectCorsHeaders(response);
      expect(response.headers.get("Cache-Control")).toBe(
        "public, s-maxage=300, stale-while-revalidate=60",
      );

      const body = (await response.json()) as PublicMeta;
      expect(body).toEqual(SAMPLE_META);
    });
  });

  describe("GET /api/v1/health", () => {
    it("returns 200 with status ok and lastIngestionAt when DB is reachable", async () => {
      const finishedAt = new Date("2026-12-06T16:30:00.000Z");
      const mockLimit = vi.fn().mockResolvedValueOnce([{ finishedAt }]);
      const mockOrderBy = vi.fn().mockReturnValueOnce({ limit: mockLimit });
      const mockWhere = vi.fn().mockReturnValueOnce({ orderBy: mockOrderBy });
      const mockFrom = vi.fn().mockReturnValueOnce({ where: mockWhere });
      const mockSelect = vi.fn().mockReturnValueOnce({ from: mockFrom });
      const mockExecute = vi.fn().mockResolvedValueOnce({ rows: [{ "?column?": 1 }] });

      mockGetDb.mockReturnValueOnce({
        execute: mockExecute,
        select: mockSelect,
      });

      const response = await getHealth();

      expect(response.status).toBe(200);
      expectCorsHeaders(response);
      expect(mockExecute).toHaveBeenCalledTimes(1);

      const body = (await response.json()) as {
        status: string;
        lastIngestionAt: string | null;
      };
      expect(body).toEqual({
        status: "ok",
        lastIngestionAt: "2026-12-06T16:30:00.000Z",
      });
    });

    it("returns 200 with lastIngestionAt: null when no completed ingestion run exists", async () => {
      const mockLimit = vi.fn().mockResolvedValueOnce([]);
      const mockOrderBy = vi.fn().mockReturnValueOnce({ limit: mockLimit });
      const mockWhere = vi.fn().mockReturnValueOnce({ orderBy: mockOrderBy });
      const mockFrom = vi.fn().mockReturnValueOnce({ where: mockWhere });
      const mockSelect = vi.fn().mockReturnValueOnce({ from: mockFrom });
      const mockExecute = vi.fn().mockResolvedValueOnce({ rows: [{ "?column?": 1 }] });

      mockGetDb.mockReturnValueOnce({
        execute: mockExecute,
        select: mockSelect,
      });

      const response = await getHealth();

      expect(response.status).toBe(200);
      expectCorsHeaders(response);
      const body = await response.json();
      expect(body).toEqual({
        status: "ok",
        lastIngestionAt: null,
      });
    });

    it("returns 503 without leaking connection details when DB fails", async () => {
      mockGetDb.mockImplementationOnce(() => {
        throw new Error("postgres://user:supersecret@ep-host.neon.tech/neondb connection failed");
      });

      const response = await getHealth();

      expect(response.status).toBe(503);
      expectCorsHeaders(response);

      const text = await response.text();
      expect(text).not.toContain("supersecret");
      expect(text).not.toContain("postgres://");
      expect(JSON.parse(text)).toMatchObject({
        status: "error",
        lastIngestionAt: null,
      });
    });
  });

  describe("OPTIONS preflight handlers", () => {
    it("returns 204 with CORS headers for all v1 endpoints", () => {
      for (const res of [
        optionsJobs(),
        optionsJobById(),
        optionsMeta(),
        optionsHealth(),
      ]) {
        expect(res.status).toBe(204);
        expectCorsHeaders(res);
      }
    });
  });
});
