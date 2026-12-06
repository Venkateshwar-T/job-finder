import type { AiMentionSource, RoleCategory } from "./types";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function clampScore(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(100, Math.max(0, value));
}

/**
 * Computes an age-decayed freshness score (0-100) from a job's reference timestamp.
 */
export function computeFreshnessScore(
  referenceDate: Date,
  now: Date = new Date(),
): number {
  const refMs = referenceDate.getTime();
  const nowMs = now.getTime();

  if (!Number.isFinite(refMs) || !Number.isFinite(nowMs)) {
    return 5;
  }

  const ageMs = nowMs - refMs;

  if (ageMs <= DAY_MS) return 100;
  if (ageMs <= 3 * DAY_MS) return 85;
  if (ageMs <= 7 * DAY_MS) return 65;
  if (ageMs <= 14 * DAY_MS) return 40;
  if (ageMs <= 30 * DAY_MS) return 20;
  return 5;
}

function getAiSignalBoost(input: {
  aiMentionSource: AiMentionSource;
  roleCategory: RoleCategory;
  aiToolsCount: number;
}): number {
  if (
    input.aiMentionSource === "description_only" ||
    input.roleCategory === "ai_video_editor"
  ) {
    return 100;
  }
  if (input.aiMentionSource === "title") {
    return 90;
  }
  if (input.aiToolsCount > 0) {
    return 80;
  }
  return 25;
}

/**
 * Computes composite job rank score balancing creative relevance, freshness,
 * AI signal (prioritizing hidden description-only AI tools), and salary disclosure.
 */
export function computeRankScore(input: {
  relevanceScore: number;
  freshnessScore: number;
  aiMentionSource: AiMentionSource;
  roleCategory: RoleCategory;
  aiToolsCount: number;
  hasSalary: boolean;
}): number {
  const relevance = clampScore(input.relevanceScore);
  const freshness = clampScore(input.freshnessScore);
  const aiSignalBoost = getAiSignalBoost(input);
  const salaryBonus = input.hasSalary ? 5 : 0;

  const rawScore =
    relevance * 0.45 +
    freshness * 0.4 +
    aiSignalBoost * 0.15 +
    salaryBonus;

  return Math.round(rawScore * 100) / 100;
}
