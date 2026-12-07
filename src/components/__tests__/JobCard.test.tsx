import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PublicJobSummary } from "@/db/queries";
import { JobCard } from "@/components/JobCard";
import { formatSalary, getRelativeTimeBadgeTone } from "@/components/job-formatters";

function makeJob(overrides: Partial<PublicJobSummary> = {}): PublicJobSummary {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    title: "Senior Brand Video Editor",
    companyName: "Atelier Motion",
    companyWebsite: "https://ateliermotion.co",
    companyLogoUrl: null,
    location: "Remote (US / EU)",
    workMode: "remote",
    regionTags: ["us", "eu"],
    employmentType: "full_time",
    roleCategory: "video_editor",
    aiTools: ["Runway", "Midjourney"],
    aiMentionSource: "description_only",
    experienceLevel: "senior",
    salary: {
      min: 90000,
      max: 120000,
      currency: "USD",
      period: "year",
    },
    requirements: ["4+ years Premiere Pro", "Generative B-roll workflows"],
    summary: "Lead short-form campaign editing and AI-assisted storyboard exploration.",
    applyUrl: "https://ateliermotion.co/careers/senior-brand-video-editor",
    postedAt: new Date("2026-12-06T12:00:00.000Z"),
    firstSeenAt: new Date("2026-12-06T12:05:00.000Z"),
    rankScore: 95,
    ...overrides,
  };
}

describe("JobCard", () => {
  it("omits legacy AI-in-Description and Sparkles slop markup cleanly", () => {
    const hiddenAiHtml = renderToStaticMarkup(
      createElement(JobCard, {
        job: makeJob({ aiMentionSource: "description_only" }),
      }),
    );
    expect(hiddenAiHtml).not.toContain("AI in Description");
    expect(hiddenAiHtml).not.toContain("lucide-sparkles");

    const noneHtml = renderToStaticMarkup(
      createElement(JobCard, {
        job: makeJob({ aiMentionSource: "none", aiTools: [] }),
      }),
    );
    expect(noneHtml).not.toContain("AI in Description");
    expect(noneHtml).not.toContain("lucide-sparkles");
  });

  it("renders up to 4 AI tool chips and a +N overflow badge when more than 4 tools exist", () => {
    const html = renderToStaticMarkup(
      createElement(JobCard, {
        job: makeJob({
          aiTools: ["Runway", "Kling", "Midjourney", "ElevenLabs", "Sora", "ComfyUI"],
        }),
      }),
    );

    expect(html).toContain("Runway");
    expect(html).toContain("Kling");
    expect(html).toContain("Midjourney");
    expect(html).toContain("ElevenLabs");
    expect(html).not.toContain("Sora");
    expect(html).not.toContain("ComfyUI");
    expect(html).toContain("+2");
  });

  it("formats annual, hourly, and undisclosed salaries cleanly", () => {
    expect(
      formatSalary({
        min: 90000,
        max: 120000,
        currency: "USD",
        period: "year",
      }),
    ).toBe("$90k–$120k / yr");

    expect(
      formatSalary({
        min: 45,
        max: 65,
        currency: "USD",
        period: "hour",
      }),
    ).toBe("$45–$65 / hr");

    expect(formatSalary(null)).toBe("Salary undisclosed");

    const annualHtml = renderToStaticMarkup(
      createElement(JobCard, { job: makeJob() }),
    );
    expect(annualHtml).toContain("$90k–$120k / yr");

    const hourlyHtml = renderToStaticMarkup(
      createElement(JobCard, {
        job: makeJob({
          salary: { min: 45, max: 65, currency: "USD", period: "hour" },
        }),
      }),
    );
    expect(hourlyHtml).toContain("$45–$65 / hr");

    expect(
      formatSalary({
        min: 1200000,
        max: 1800000,
        currency: "INR",
        period: "year",
      }),
    ).toBe("₹1200k–₹1800k / yr");

    const undisclosedHtml = renderToStaticMarkup(
      createElement(JobCard, {
        job: makeJob({ salary: null }),
      }),
    );
    expect(undisclosedHtml).not.toContain("Salary undisclosed");
  });

  it("never renders internal source attribution strings and includes direct outbound apply link", () => {
    const jobWithExtraInternalProps = {
      ...makeJob(),
      sourceId: "src-greenhouse-42",
      sourcePriority: 1,
    } as PublicJobSummary;

    const html = renderToStaticMarkup(
      createElement(JobCard, { job: jobWithExtraInternalProps }),
    );

    expect(html).not.toMatch(/sourceId/i);
    expect(html).not.toMatch(/sourcePriority/i);
    expect(html).not.toMatch(/Greenhouse/i);
    expect(html).not.toMatch(/RemoteOK/i);

    expect(html).toContain(">Apply<");
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('href="https://ateliermotion.co/careers/senior-brand-video-editor"');
  });

  it("highlights freshness timestamps cleanly for recent (<=48h) and older (3d+) roles", () => {
    const now = new Date("2026-12-07T12:00:00.000Z");
    const freshTone = getRelativeTimeBadgeTone(
      new Date("2026-12-06T18:00:00.000Z"),
      new Date("2026-12-06T18:00:00.000Z"),
      now,
    );
    expect(freshTone.isFreshHighlight).toBe(true);
    expect(freshTone.className).toContain("#ECFDF5");

    const olderTone = getRelativeTimeBadgeTone(
      new Date("2026-12-02T12:00:00.000Z"),
      new Date("2026-12-02T12:00:00.000Z"),
      now,
    );
    expect(olderTone.isFreshHighlight).toBe(false);
    expect(olderTone.className).toContain("#EFF6FF");

    const html = renderToStaticMarkup(
      createElement(JobCard, {
        job: makeJob(),
      }),
    );
    expect(html).toContain("<time");
  });
});
