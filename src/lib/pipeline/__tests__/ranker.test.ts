import { describe, expect, it } from "vitest";
import { computeFreshnessScore, computeRankScore } from "../ranker";

describe("computeFreshnessScore", () => {
  const now = new Date("2026-12-06T12:00:00Z");

  it("matches exact spec freshness buckets across boundaries", () => {
    const hoursAgo = (hours: number) =>
      new Date(now.getTime() - hours * 60 * 60 * 1000);

    // Future / clock skew and <= 24h
    expect(computeFreshnessScore(hoursAgo(-2), now)).toBe(100);
    expect(computeFreshnessScore(hoursAgo(0), now)).toBe(100);
    expect(computeFreshnessScore(hoursAgo(24), now)).toBe(100);

    // 1-3d (> 24h and <= 72h)
    expect(computeFreshnessScore(hoursAgo(24.01), now)).toBe(85);
    expect(computeFreshnessScore(hoursAgo(72), now)).toBe(85);

    // 3-7d (> 72h and <= 168h)
    expect(computeFreshnessScore(hoursAgo(72.01), now)).toBe(65);
    expect(computeFreshnessScore(hoursAgo(168), now)).toBe(65);

    // 7-14d (> 7d and <= 14d)
    expect(computeFreshnessScore(hoursAgo(168.01), now)).toBe(40);
    expect(computeFreshnessScore(hoursAgo(14 * 24), now)).toBe(40);

    // 14-30d (> 14d and <= 30d)
    expect(computeFreshnessScore(hoursAgo(14 * 24 + 0.01), now)).toBe(20);
    expect(computeFreshnessScore(hoursAgo(30 * 24), now)).toBe(20);

    // > 30d
    expect(computeFreshnessScore(hoursAgo(30 * 24 + 0.01), now)).toBe(5);
    expect(computeFreshnessScore(hoursAgo(60 * 24), now)).toBe(5);
  });
});

describe("computeRankScore", () => {
  it("applies exact weighted formula and aiSignalBoost tiers", () => {
    // description_only -> aiSignalBoost = 100
    expect(
      computeRankScore({
        relevanceScore: 80,
        freshnessScore: 100,
        aiMentionSource: "description_only",
        roleCategory: "video_editor",
        aiToolsCount: 2,
        hasSalary: false,
      }),
    ).toBe(91); // 80*0.45 (36) + 100*0.40 (40) + 100*0.15 (15) = 91

    // ai_video_editor roleCategory -> aiSignalBoost = 100 even when aiMentionSource is title
    expect(
      computeRankScore({
        relevanceScore: 80,
        freshnessScore: 100,
        aiMentionSource: "title",
        roleCategory: "ai_video_editor",
        aiToolsCount: 1,
        hasSalary: true,
      }),
    ).toBe(96); // 36 + 40 + 15 + 5 = 96

    // title (non ai_video_editor) -> aiSignalBoost = 90
    expect(
      computeRankScore({
        relevanceScore: 80,
        freshnessScore: 100,
        aiMentionSource: "title",
        roleCategory: "content_creator",
        aiToolsCount: 1,
        hasSalary: false,
      }),
    ).toBe(89.5); // 36 + 40 + 13.5 = 89.5

    // aiToolsCount > 0 with aiMentionSource === "none" -> aiSignalBoost = 80
    expect(
      computeRankScore({
        relevanceScore: 80,
        freshnessScore: 100,
        aiMentionSource: "none",
        roleCategory: "video_editor",
        aiToolsCount: 1,
        hasSalary: false,
      }),
    ).toBe(88); // 36 + 40 + 12 = 88

    // none with 0 tools -> aiSignalBoost = 25
    expect(
      computeRankScore({
        relevanceScore: 80,
        freshnessScore: 100,
        aiMentionSource: "none",
        roleCategory: "photographer",
        aiToolsCount: 0,
        hasSalary: false,
      }),
    ).toBe(79.75); // 36 + 40 + 3.75 = 79.75
  });

  it("ranks hidden-AI jobs above equivalent traditional jobs and adds +5 for salary disclosure", () => {
    const traditional = computeRankScore({
      relevanceScore: 85,
      freshnessScore: 85,
      aiMentionSource: "none",
      roleCategory: "video_editor",
      aiToolsCount: 0,
      hasSalary: false,
    });
    const hiddenAi = computeRankScore({
      relevanceScore: 85,
      freshnessScore: 85,
      aiMentionSource: "description_only",
      roleCategory: "video_editor",
      aiToolsCount: 2,
      hasSalary: false,
    });
    const hiddenAiWithSalary = computeRankScore({
      relevanceScore: 85,
      freshnessScore: 85,
      aiMentionSource: "description_only",
      roleCategory: "video_editor",
      aiToolsCount: 2,
      hasSalary: true,
    });

    expect(hiddenAi).toBeGreaterThan(traditional);
    expect(hiddenAiWithSalary - hiddenAi).toBe(5);
  });
});
