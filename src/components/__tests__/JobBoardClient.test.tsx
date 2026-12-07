import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PublicMeta } from "@/db/queries";
import {
  JobBoardClient,
  shouldCommitLoadMoreResponse,
} from "@/components/JobBoardClient";
import type { PublicJobCardData } from "@/components/job-formatters";

const SAMPLE_META: PublicMeta = {
  totalActive: 1,
  hiddenAiCount: 1,
  indiaCount: 0,
  roleCategories: { ai_video_editor: 1 },
  workModes: { remote: 1 },
  employmentTypes: { full_time: 1 },
  topAiTools: [{ value: "Runway", count: 1 }],
};

const SAMPLE_JOB: PublicJobCardData = {
  id: "11111111-1111-1111-1111-111111111111",
  title: "AI Video Editor",
  companyName: "Atelier Motion",
  companyWebsite: "https://ateliermotion.co",
  companyLogoUrl: null,
  location: "Remote",
  workMode: "remote",
  regionTags: ["global"],
  employmentType: "full_time",
  roleCategory: "ai_video_editor",
  aiTools: ["Runway"],
  aiMentionSource: "description_only",
  experienceLevel: "mid",
  salary: null,
  requirements: [],
  summary: "Edit AI video spots.",
  applyUrl: "https://ateliermotion.co/jobs/1",
  postedAt: "2026-12-06T12:00:00.000Z",
  firstSeenAt: "2026-12-06T12:00:00.000Z",
  rankScore: 92,
};

describe("JobBoardClient pagination guard and SSR rendering", () => {
  it("shouldCommitLoadMoreResponse rejects aborted, token-mismatched, or query-mismatched responses", () => {
    expect(
      shouldCommitLoadMoreResponse({
        aborted: false,
        requestToken: 3,
        currentToken: 3,
        requestQueryString: "q=runway",
        currentQueryString: "q=runway",
      }),
    ).toBe(true);

    expect(
      shouldCommitLoadMoreResponse({
        aborted: true,
        requestToken: 3,
        currentToken: 3,
        requestQueryString: "q=runway",
        currentQueryString: "q=runway",
      }),
    ).toBe(false);

    expect(
      shouldCommitLoadMoreResponse({
        aborted: false,
        requestToken: 2,
        currentToken: 3,
        requestQueryString: "q=runway",
        currentQueryString: "q=runway",
      }),
    ).toBe(false);

    expect(
      shouldCommitLoadMoreResponse({
        aborted: false,
        requestToken: 3,
        currentToken: 3,
        requestQueryString: "q=runway",
        currentQueryString: "q=kling",
      }),
    ).toBe(false);
  });

  it("renders initial jobs and load-more button cleanly", () => {
    const html = renderToStaticMarkup(
      createElement(JobBoardClient, {
        initialJobs: [SAMPLE_JOB],
        initialNextCursor: "eyJvZmZzZXQiOjIwfQ",
        initialMeta: SAMPLE_META,
      }),
    );

    expect(html).toContain("AI Video Editor");
    expect(html).toContain("Load More Roles");
  });
});
