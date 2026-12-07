import { describe, expect, it } from "vitest";
import {
  DEFAULT_FILTERS,
  buildJobsApiSearchParams,
  getSafeExternalUrl,
  mergePaginatedJobs,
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

  it("buildJobsApiSearchParams serializes non-default filters, region, and cursor", () => {
    const params = buildJobsApiSearchParams(
      {
        ...DEFAULT_FILTERS,
        q: "  runway  ",
        category: "ai_video_editor",
        region: "india",
        hasSalary: true,
        sort: "fresh",
      },
      "cursor-abc",
    );

    expect(params.get("q")).toBe("runway");
    expect(params.get("category")).toBe("ai_video_editor");
    expect(params.get("region")).toBe("india");
    expect(params.get("hasSalary")).toBe("true");
    expect(params.get("sort")).toBe("fresh");
    expect(params.get("cursor")).toBe("cursor-abc");
    expect(params.has("aiOnly")).toBe(false);
    expect(params.has("hiddenAiOnly")).toBe(false);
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
