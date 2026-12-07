import { describe, expect, it } from "vitest";
import {
  DEFAULT_FILTERS,
  SORT_OPTIONS,
  buildJobsApiSearchParams,
  getSafeExternalUrl,
  hasActiveFilters,
  mergePaginatedJobs,
  resetBoardFilters,
  type PublicJobCardData,
} from "@/components/job-formatters";

function makeCardData(id: string, title = "Video Editor"): PublicJobCardData {
  return {
    id,
    title,
    companyName: "Atelier Motion",
    companyWebsite: "https://ateliermotion.co",
    companyLogoUrl: null,
    location: "Remote",
    workMode: "remote",
    regionTags: ["global"],
    employmentType: "full_time",
    roleCategory: "video_editor",
    aiTools: ["Runway"],
    aiMentionSource: "description_only",
    experienceLevel: "mid",
    salary: null,
    requirements: [],
    summary: "Role summary",
    applyUrl: "https://ateliermotion.co/jobs/1",
    postedAt: "2026-12-06T12:00:00.000Z",
    firstSeenAt: "2026-12-06T12:00:00.000Z",
    rankScore: 90,
  };
}

describe("job-formatters pagination and URL helpers", () => {
  it("mergePaginatedJobs deduplicates by id while preserving order", () => {
    const existing = [makeCardData("1", "First"), makeCardData("2", "Second")];
    const incoming = [makeCardData("2", "Duplicate Second"), makeCardData("3", "Third")];

    const merged = mergePaginatedJobs(existing, incoming);
    expect(merged.map((job) => job.id)).toEqual(["1", "2", "3"]);
    expect(merged[1].title).toBe("Second");
  });

  it("buildJobsApiSearchParams serializes non-default filters, region, and cursor with latest-first default", () => {
    expect(DEFAULT_FILTERS.sort).toBe("fresh");
    expect(SORT_OPTIONS.map((o) => o.value)).toEqual(["fresh", "salary"]);

    const params = buildJobsApiSearchParams(
      {
        ...DEFAULT_FILTERS,
        q: "  runway  ",
        category: "ai_video_editor",
        region: "india",
        hasSalary: true,
        sort: "salary",
      },
      "cursor-abc",
    );

    expect(params.get("q")).toBe("runway");
    expect(params.get("category")).toBe("ai_video_editor");
    expect(params.get("region")).toBe("india");
    expect(params.get("hasSalary")).toBe("true");
    expect(params.get("sort")).toBe("salary");
    expect(params.get("cursor")).toBe("cursor-abc");
    expect(params.has("aiOnly")).toBe(false);
    expect(params.has("hiddenAiOnly")).toBe(false);

    const defaultParams = buildJobsApiSearchParams(DEFAULT_FILTERS);
    expect(defaultParams.has("sort")).toBe(false);
  });

  it("resetBoardFilters clears filters while preserving selected region", () => {
    expect(hasActiveFilters({ ...DEFAULT_FILTERS, region: "india" })).toBe(false);
    expect(hasActiveFilters({ ...DEFAULT_FILTERS, workMode: "remote" })).toBe(true);
    expect(hasActiveFilters({ ...DEFAULT_FILTERS, sort: "salary" })).toBe(true);

    const reset = resetBoardFilters({
      q: "runway",
      category: "ai_video_editor",
      region: "india",
      workMode: "remote",
      employmentType: "full_time",
      experienceLevel: "senior",
      aiTool: "Runway",
      hasSalary: true,
      postedWithin: "7d",
      sort: "salary",
    });

    expect(reset).toEqual({
      ...DEFAULT_FILTERS,
      region: "india",
    });
  });

  it("getSafeExternalUrl permits http/https URLs and rejects unsafe schemes", () => {
    expect(getSafeExternalUrl("https://studio.example/jobs/1")).toBe(
      "https://studio.example/jobs/1",
    );
    expect(getSafeExternalUrl("javascript:alert(1)")).toBeNull();
    expect(getSafeExternalUrl("data:text/html,hi")).toBeNull();
    expect(getSafeExternalUrl(null)).toBeNull();
  });
});
