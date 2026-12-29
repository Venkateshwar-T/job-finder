import {
  GoogleGenAI,
  Type,
  type GenerateContentConfig,
  type Schema,
} from "@google/genai";
import { z } from "zod";
import { normalizeAiToolName } from "./ai-tools";
import type { ExtractedJobData, RawJobListing } from "./types";

export { normalizeAiToolName } from "./ai-tools";

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_GEMINI_FALLBACK_MODELS = ["gemini-3.1-flash-lite"] as const;
export const MAX_DESCRIPTION_CHARS = 8_000;
export const BATCH_MAX_DESCRIPTION_CHARS = 4_500;
export const DEFAULT_EXTRACTION_BATCH_SIZE = 6;
export const DEFAULT_MAX_RETRIES = 3;
export const DEFAULT_FALLBACK_MAX_RETRIES = 1;
export const DEFAULT_RETRY_DELAY_MS = 2_000;
export const MAX_RETRY_BACKOFF_MS = 15_000;

export const ExtractedJobSchema = z.object({
  isRelevantCreativeRole: z.boolean(),
  roleCategory: z.enum([
    "ai_video_editor",
    "video_editor",
    "social_media_manager",
    "photographer",
    "content_creator",
    "other_creative",
  ]),
  employmentType: z.enum([
    "full_time",
    "part_time",
    "contract",
    "freelance",
    "unknown",
  ]),
  workMode: z.enum(["remote", "hybrid", "onsite", "unknown"]),
  locationRaw: z.string().nullable(),
  regionTags: z.array(z.string()),
  experienceLevel: z.enum(["entry", "mid", "senior", "lead", "unknown"]),
  salaryMin: z.number().finite().nullable(),
  salaryMax: z.number().finite().nullable(),
  salaryCurrency: z.string().nullable(),
  salaryPeriod: z.enum(["year", "month", "hour", "project"]).nullable(),
  companyName: z.string(),
  companyWebsite: z.string().nullable(),
  aiTools: z.array(z.string()),
  aiMentionSource: z.enum(["title", "description_only", "none"]),
  requirements: z.array(z.string()),
  summary: z.string(),
  relevanceScore: z.number().finite(),
});

// Compile-time check ensuring Zod schema matches ExtractedJobData exactly.
type _EnsureSchemaMatchesExtractedJobData =
  z.infer<typeof ExtractedJobSchema> extends ExtractedJobData
    ? ExtractedJobData extends z.infer<typeof ExtractedJobSchema>
      ? true
      : never
    : never;
const _schemaCheck: _EnsureSchemaMatchesExtractedJobData = true;
void _schemaCheck;

export interface GeminiGenerateParams {
  model: string;
  contents: string;
  config: GenerateContentConfig;
}

export type GeminiGenerateFn = (
  params: GeminiGenerateParams,
) => Promise<{ text?: string | null }>;

export interface ExtractJobDeps {
  client?: GeminiGenerateFn;
  maxRetries?: number;
  retryDelayMs?: number | ((retryAttempt: number) => number);
  apiKey?: string;
  fallbackModels?: string[];
}

const GEMINI_JOB_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    isRelevantCreativeRole: {
      type: Type.BOOLEAN,
      description:
        "True only for hands-on creative production roles (video editor, AI video editor, social media manager, photographer, content/UGC creator, motion designer, creative producer). False for sales, engineering, HR, or support roles even if they sell to or support creators.",
    },
    roleCategory: {
      type: Type.STRING,
      format: "enum",
      enum: [
        "ai_video_editor",
        "video_editor",
        "social_media_manager",
        "photographer",
        "content_creator",
        "other_creative",
      ],
    },
    employmentType: {
      type: Type.STRING,
      format: "enum",
      enum: ["full_time", "part_time", "contract", "freelance", "unknown"],
    },
    workMode: {
      type: Type.STRING,
      format: "enum",
      enum: ["remote", "hybrid", "onsite", "unknown"],
    },
    locationRaw: {
      type: Type.STRING,
      nullable: true,
    },
    regionTags: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    experienceLevel: {
      type: Type.STRING,
      format: "enum",
      enum: ["entry", "mid", "senior", "lead", "unknown"],
    },
    salaryMin: {
      type: Type.INTEGER,
      nullable: true,
    },
    salaryMax: {
      type: Type.INTEGER,
      nullable: true,
    },
    salaryCurrency: {
      type: Type.STRING,
      nullable: true,
    },
    salaryPeriod: {
      type: Type.STRING,
      format: "enum",
      enum: ["year", "month", "hour", "project"],
      nullable: true,
    },
    companyName: {
      type: Type.STRING,
    },
    companyWebsite: {
      type: Type.STRING,
      nullable: true,
    },
    aiTools: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    aiMentionSource: {
      type: Type.STRING,
      format: "enum",
      enum: ["title", "description_only", "none"],
    },
    requirements: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    summary: {
      type: Type.STRING,
    },
    relevanceScore: {
      type: Type.INTEGER,
    },
  },
  required: [
    "isRelevantCreativeRole",
    "roleCategory",
    "employmentType",
    "workMode",
    "locationRaw",
    "regionTags",
    "experienceLevel",
    "salaryMin",
    "salaryMax",
    "salaryCurrency",
    "salaryPeriod",
    "companyName",
    "companyWebsite",
    "aiTools",
    "aiMentionSource",
    "requirements",
    "summary",
    "relevanceScore",
  ],
};

const GEMINI_BATCH_JOB_RESPONSE_SCHEMA: Schema = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      index: {
        type: Type.INTEGER,
        description: "Exact 0-based listing index matching the input prompt.",
      },
      ...GEMINI_JOB_RESPONSE_SCHEMA.properties,
    },
    required: ["index", ...(GEMINI_JOB_RESPONSE_SCHEMA.required ?? [])],
  },
};

const ExtractedJobBatchItemSchema = ExtractedJobSchema.extend({
  index: z.number().int().nonnegative(),
});

const SYSTEM_INSTRUCTION = `You extract structured job metadata for a focused remote job discovery board serving AI Video Editors and Video Editors.

Follow these strict classification rules:
1. isRelevantCreativeRole: Set true ONLY if the job directly centers on hands-on video editing or AI video generation:
   - AI video editing or AI video generation workflows (Runway, Kling, Sora, HeyGen, Veo, Pika, ComfyUI, Luma Dream Machine, Flux, Opus Clip, CapCut, etc.)
   - Video editing, reel/shorts editing (Instagram Reels, YouTube Shorts, TikTok, YouTube), video ad editing, video post-production, color grading, or hands-on video production/videography
   Set FALSE for everything else: standalone social media managers (unless video editing is the primary role), standalone photographers/photo retouchers, marketing/growth/brand managers, copywriters, podcast/audio-only editors, UI/UX or software Product Designers, Design Systems engineers, software/ML/platform engineers, sales reps (Account Executive, SDR), customer support/escalations, recruiting, finance, legal, or general operations—even if they work at an AI creative startup.
2. roleCategory:
   - "ai_video_editor" for AI video editors, AI video generation specialists, or video/reel editors heavily using generative AI video tools.
   - "video_editor" for video editors, reels/shorts/YouTube/TikTok editors, video ad editors, videographers, colorists, or hands-on video producers.
   - Use "content_creator", "social_media_manager", "photographer", or "other_creative" only when accurately describing a non-video role (with isRelevantCreativeRole set to false).
3. aiMentionSource:
   - "title" if AI or generative AI creative tools are explicitly referenced in the job title.
   - "description_only" if the title does not mention AI, but the description or tags mention generative AI tools/workflows (e.g. Runway, HeyGen, ComfyUI, Midjourney, Kling, Sora, ElevenLabs, Veo, Flux).
   - "none" if no AI tools or AI workflows are mentioned anywhere.
4. aiTools: Extract specific named AI & creative tools mentioned in the job (e.g. Runway, ComfyUI, Midjourney, HeyGen, ElevenLabs, Kling, Sora, Veo, Flux, Pika, Synthesia, Descript, Adobe Firefly, CapCut, Luma Dream Machine, Opus Clip, Premiere Pro, After Effects, DaVinci Resolve). Do not invent tools not mentioned.
5. regionTags: Concise normalized tags such as "India", "US", "UK", "EU", "Canada", "APAC", "Global Remote", or city/country names when specified. Always include "India" if the role is based in India (e.g. Bengaluru, Bangalore, Mumbai, Delhi, NCR, Gurugram, Gurgaon, Noida, Hyderabad, Pune, Chennai, Kolkata) or explicitly accepts applicants in India / pays INR.
6. relevanceScore: Integer from 0 to 100 (90-100 for AI Video Editors and AI Video Generation roles; 80-95 for Video/Reel/YouTube/Short-form Editors; 0-25 if irrelevant or not focused on video editing).
7. summary: 1-2 concise, factual sentences summarizing the role and key tools/deliverables.
When extracting a batch array, return exactly one object per input listing with its exact matching 0-based "index".`;

const TRANSIENT_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
const NON_TRANSIENT_HTTP_STATUSES = new Set([400, 401, 403, 404, 422]);

export function getGeminiModelName(): string {
  return process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

export function getGeminiModelChain(fallbackModelsOverride?: string[]): string[] {
  const primary = getGeminiModelName();
  const rawFallbacks =
    fallbackModelsOverride !== undefined
      ? fallbackModelsOverride
      : process.env.GEMINI_FALLBACK_MODELS !== undefined
        ? process.env.GEMINI_FALLBACK_MODELS.split(",")
        : [...DEFAULT_GEMINI_FALLBACK_MODELS];

  const chain: string[] = [primary];
  for (const candidate of rawFallbacks) {
    const trimmed = candidate.trim();
    if (trimmed && !chain.includes(trimmed)) {
      chain.push(trimmed);
    }
  }
  return chain;
}

export function truncateDescription(
  descriptionText: string,
  maxChars: number = MAX_DESCRIPTION_CHARS,
): string {
  if (!descriptionText || descriptionText.length <= maxChars) {
    return descriptionText ?? "";
  }

  let end = maxChars;
  const lastCodeUnit = descriptionText.charCodeAt(end - 1);
  // Avoid splitting a UTF-16 surrogate pair at the boundary.
  if (lastCodeUnit >= 0xd800 && lastCodeUnit <= 0xdbff && end > 0) {
    end -= 1;
  }

  return descriptionText.slice(0, end);
}

function normalizeStringList(items: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const item of items) {
    const cleaned = item.trim().replace(/\s+/g, " ");
    if (!cleaned) {
      continue;
    }
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(cleaned);
    }
  }

  return result;
}

function normalizeAiTools(tools: string[]): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];

  for (const tool of tools) {
    const clean = normalizeAiToolName(tool);
    if (!clean) {
      continue;
    }
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      normalized.push(clean);
    }
  }

  return normalized;
}

function clampRelevanceScore(score: number): number {
  if (!Number.isFinite(score)) {
    return 0;
  }
  return Math.round(Math.min(100, Math.max(0, score)));
}

function normalizeSalaryValue(val: number | null): number | null {
  if (val === null || !Number.isFinite(val)) {
    return null;
  }
  const rounded = Math.round(val);
  return rounded > 0 ? rounded : null;
}

const INDIA_SIGNAL_REGEX =
  /\b(?:india|bengaluru|bangalore|mumbai|new\s+delhi|delhi\s*ncr|delhi|gurugram|gurgaon|noida|hyderabad|pune|chennai|kolkata|ahmedabad|jaipur|kochi|chandigarh|indore|inr|ist)\b|₹/i;

function enrichRegionTags(
  tags: string[],
  locationRaw: string | null,
  listing: RawJobListing,
): string[] {
  const normalized = normalizeStringList(tags);
  const hasIndiaTag = normalized.some((t) => t.toLowerCase() === "india");
  if (!hasIndiaTag) {
    const locationBlob = [
      locationRaw ?? "",
      listing.locationRaw ?? "",
      listing.title,
      ...(listing.tags ?? []),
    ].join(" ");
    if (
      INDIA_SIGNAL_REGEX.test(locationBlob) ||
      /\b(?:based\s+in\s+india|hiring\s+in\s+india|remote\s*[-–—]?\s*india|india\s+remote)\b/i.test(
        listing.descriptionText.slice(0, 2_000),
      )
    ) {
      normalized.push("India");
    }
  }
  return normalized;
}

function normalizeExtractedData(
  parsed: ExtractedJobData,
  listing: RawJobListing,
): ExtractedJobData {
  const companyName = parsed.companyName.trim() || listing.companyName.trim();
  const companyWebsite = parsed.companyWebsite?.trim() || null;
  const locationRaw = parsed.locationRaw?.trim() || null;
  const salaryCurrency = parsed.salaryCurrency?.trim()
    ? parsed.salaryCurrency.trim().toUpperCase()
    : null;

  let salaryMin = normalizeSalaryValue(parsed.salaryMin);
  let salaryMax = normalizeSalaryValue(parsed.salaryMax);
  if (salaryMin !== null && salaryMax !== null && salaryMin > salaryMax) {
    [salaryMin, salaryMax] = [salaryMax, salaryMin];
  }

  return {
    ...parsed,
    companyName,
    companyWebsite,
    locationRaw,
    salaryMin,
    salaryMax,
    salaryCurrency,
    regionTags: enrichRegionTags(parsed.regionTags, locationRaw, listing),
    aiTools: normalizeAiTools(parsed.aiTools),
    requirements: normalizeStringList(parsed.requirements),
    summary: parsed.summary.trim(),
    relevanceScore: clampRelevanceScore(parsed.relevanceScore),
  };
}

function buildExtractionPrompt(
  listing: RawJobListing,
  maxDescriptionChars: number = MAX_DESCRIPTION_CHARS,
): string {
  const truncatedDescription = truncateDescription(
    listing.descriptionText,
    maxDescriptionChars,
  );

  const metadataLines = [
    `Title: ${listing.title}`,
    `Company: ${listing.companyName}`,
    listing.companyWebsite ? `Company Website: ${listing.companyWebsite}` : null,
    listing.locationRaw ? `Location: ${listing.locationRaw}` : null,
    listing.workModeHint ? `Work Mode Hint: ${listing.workModeHint}` : null,
    listing.employmentTypeHint
      ? `Employment Type Hint: ${listing.employmentTypeHint}`
      : null,
    listing.salaryMinHint != null || listing.salaryMaxHint != null
      ? `Salary Hint: ${listing.salaryMinHint ?? "?"}-${listing.salaryMaxHint ?? "?"} ${listing.salaryCurrencyHint ?? ""} ${listing.salaryPeriodHint ?? ""}`.trim()
      : null,
    listing.tags?.length ? `Tags: ${listing.tags.join(", ")}` : null,
  ].filter(Boolean);

  return `${metadataLines.join("\n")}\n\nDescription:\n${truncatedDescription}`;
}

function buildBatchExtractionPrompt(listings: RawJobListing[]): string {
  const blocks = listings.map(
    (listing, index) =>
      `=== LISTING INDEX ${index} ===\n${buildExtractionPrompt(listing, BATCH_MAX_DESCRIPTION_CHARS)}`,
  );
  return `Extract structured job metadata for each of the ${listings.length} job listings below. Return a JSON array with exactly ${listings.length} objects, each carrying its matching 0-based "index".\n\n${blocks.join("\n\n")}`;
}

function getErrorStatus(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null) {
    return undefined;
  }

  const record = error as Record<string, unknown>;
  for (const key of ["status", "statusCode"]) {
    const val = record[key];
    if (typeof val === "number" && Number.isFinite(val)) {
      return val;
    }
  }

  if (typeof record.cause === "object" && record.cause !== null) {
    return getErrorStatus(record.cause);
  }

  return undefined;
}

function isTransientError(error: unknown): boolean {
  const status = getErrorStatus(error);
  if (status !== undefined) {
    if (NON_TRANSIENT_HTTP_STATUSES.has(status)) {
      return false;
    }
    if (TRANSIENT_HTTP_STATUSES.has(status)) {
      return true;
    }
  }

  const message =
    error instanceof Error ? error.message : String(error ?? "");
  if (
    /\b(?:http|status(?:\s+code)?|error)\s*[:=]?\s*(?:400|401|403|404|422)\b/i.test(
      message,
    )
  ) {
    return false;
  }

  // Daily free-tier quota exhaustion (RequestsPerDay / retries hours away)
  // will not recover within a worker run, so fail fast instead of sleeping 65s per job.
  if (/GenerateRequestsPerDay|requests?\s+per\s+day\s+limit/i.test(message)) {
    return false;
  }

  return (
    /\b(?:408|429|500|502|503|504)\b/.test(message) ||
    /(?:rate\s*limit|too\s*many\s*requests|resource\s*exhausted|unavailable|timeout|timed\s*out|econnreset|econnrefused|etimedout|fetch\s*failed|network)/i.test(
      message,
    )
  );
}

const MAX_SERVER_RETRY_DELAY_MS = 65_000;

export function parseServerRetryDelayMs(error: unknown): number | null {
  const message =
    error instanceof Error ? error.message : String(error ?? "");

  const phraseMatch = message.match(/retry\s+in\s+(\d+(?:\.\d+)?)s/i);
  if (phraseMatch) {
    const seconds = Number(phraseMatch[1]);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(
        MAX_SERVER_RETRY_DELAY_MS,
        Math.ceil(seconds * 1_000) + 1_000,
      );
    }
  }

  const jsonMatch = message.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i);
  if (jsonMatch) {
    const seconds = Number(jsonMatch[1]);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(
        MAX_SERVER_RETRY_DELAY_MS,
        Math.ceil(seconds * 1_000) + 1_000,
      );
    }
  }

  return null;
}

function computeRetryDelay(
  retryAttempt: number,
  retryDelayMs?: number | ((retryAttempt: number) => number),
  error?: unknown,
): number {
  if (typeof retryDelayMs === "function") {
    return Math.max(0, retryDelayMs(retryAttempt));
  }

  if (retryDelayMs !== undefined) {
    return retryDelayMs <= 0
      ? 0
      : Math.min(MAX_RETRY_BACKOFF_MS, retryDelayMs * 3 ** retryAttempt);
  }

  const backoffMs = Math.min(
    MAX_RETRY_BACKOFF_MS,
    DEFAULT_RETRY_DELAY_MS * 3 ** retryAttempt,
  );
  const serverDelayMs = parseServerRetryDelayMs(error) ?? 0;
  return Math.max(backoffMs, serverDelayMs);
}

async function callGeminiWithFallback(params: {
  client: GeminiGenerateFn;
  contents: string;
  config: GenerateContentConfig;
  deps?: ExtractJobDeps;
  label: string;
}): Promise<{ text?: string | null }> {
  const { client, contents, config, deps, label } = params;
  const models = getGeminiModelChain(deps?.fallbackModels);
  const primaryMaxRetries = Math.max(0, deps?.maxRetries ?? DEFAULT_MAX_RETRIES);
  let totalAttempts = 0;
  let lastErrorMessage = "";

  for (let modelIndex = 0; modelIndex < models.length; modelIndex += 1) {
    const model = models[modelIndex];
    const maxRetries =
      modelIndex === 0
        ? primaryMaxRetries
        : Math.min(primaryMaxRetries, DEFAULT_FALLBACK_MAX_RETRIES);

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      totalAttempts += 1;
      try {
        return await client({ model, contents, config });
      } catch (error) {
        const errorMessage =
          error instanceof Error ? error.message : String(error);
        lastErrorMessage = errorMessage;
        const transient = isTransientError(error);

        if (!transient) {
          throw new Error(
            `${label} with non-retryable error: ${errorMessage}`,
          );
        }

        if (attempt < maxRetries) {
          const delayMs = computeRetryDelay(attempt, deps?.retryDelayMs, error);
          await sleep(delayMs);
        }
      }
    }

    if (modelIndex < models.length - 1) {
      console.warn(
        `[extractor] Model "${model}" exhausted transient retries for ${label}; falling back to "${models[modelIndex + 1]}".`,
      );
    }
  }

  throw new Error(
    `${label} after ${totalAttempts} attempts: ${lastErrorMessage}`,
  );
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const DEFAULT_GEMINI_TIMEOUT_MS = 45_000;

function createDefaultGeminiClient(apiKey?: string): GeminiGenerateFn {
  const resolvedKey = apiKey ?? process.env.GEMINI_API_KEY;
  if (!resolvedKey) {
    throw new Error(
      "GEMINI_API_KEY environment variable is required when no Gemini client is injected.",
    );
  }

  const ai = new GoogleGenAI({
    apiKey: resolvedKey,
    httpOptions: { timeout: DEFAULT_GEMINI_TIMEOUT_MS },
  });
  return async (params) => {
    const abortSignal = params.config?.abortSignal ?? AbortSignal.timeout(DEFAULT_GEMINI_TIMEOUT_MS);
    return ai.models.generateContent({
      ...params,
      config: {
        ...params.config,
        abortSignal,
      },
    });
  };
}

function stripOptionalCodeFence(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed.startsWith("```")) {
    return trimmed;
  }
  return trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
}

function parseAndValidateGeminiResponse(
  rawText: string | null | undefined,
  listing: RawJobListing,
): ExtractedJobData {
  if (!rawText || !rawText.trim()) {
    throw new Error(
      `Gemini returned an empty response for job "${listing.title}".`,
    );
  }

  const jsonCandidate = stripOptionalCodeFence(rawText);

  let decoded: unknown;
  try {
    decoded = JSON.parse(jsonCandidate);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Gemini returned malformed JSON for job "${listing.title}": ${reason}`,
    );
  }

  const validation = ExtractedJobSchema.safeParse(decoded);
  if (!validation.success) {
    const issues = validation.error.issues
      .map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`)
      .join("; ");
    throw new Error(
      `Gemini response failed schema validation for job "${listing.title}": ${issues}`,
    );
  }

  return normalizeExtractedData(validation.data, listing);
}

/**
 * Extracts and normalizes structured job metadata from a RawJobListing using
 * Gemini structured JSON output, Zod validation, and exponential backoff retries
 * for transient HTTP 429/503 errors.
 */
export async function extractJobWithGemini(
  listing: RawJobListing,
  deps?: ExtractJobDeps,
): Promise<ExtractedJobData> {
  const client = deps?.client ?? createDefaultGeminiClient(deps?.apiKey);
  const contents = buildExtractionPrompt(listing);
  const config: GenerateContentConfig = {
    systemInstruction: SYSTEM_INSTRUCTION,
    temperature: 0.1,
    responseMimeType: "application/json",
    responseSchema: GEMINI_JOB_RESPONSE_SCHEMA,
  };

  const response = await callGeminiWithFallback({
    client,
    contents,
    config,
    deps,
    label: `Gemini extraction failed for job "${listing.title}"`,
  });

  return parseAndValidateGeminiResponse(response?.text, listing);
}

function parseAndValidateBatchGeminiResponse(
  rawText: string | null | undefined,
  listings: RawJobListing[],
): ExtractedJobData[] {
  if (!rawText || !rawText.trim()) {
    throw new Error("Gemini returned an empty batch response.");
  }

  const jsonCandidate = stripOptionalCodeFence(rawText);

  let decoded: unknown;
  try {
    decoded = JSON.parse(jsonCandidate);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Gemini returned malformed batch JSON: ${reason}`);
  }

  const validation = z.array(ExtractedJobBatchItemSchema).safeParse(decoded);
  if (!validation.success) {
    const issues = validation.error.issues
      .map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Gemini batch response failed schema validation: ${issues}`);
  }

  if (validation.data.length !== listings.length) {
    throw new Error(
      `Gemini batch response length mismatch: expected ${listings.length}, received ${validation.data.length}.`,
    );
  }

  const mapped = new Array<ExtractedJobData | undefined>(listings.length);
  for (const item of validation.data) {
    if (item.index < 0 || item.index >= listings.length) {
      throw new Error(`Gemini batch response contained out-of-range index ${item.index}.`);
    }
    if (mapped[item.index] !== undefined) {
      throw new Error(`Gemini batch response contained duplicate index ${item.index}.`);
    }
    const { index, ...jobData } = item;
    mapped[index] = normalizeExtractedData(jobData, listings[index]);
  }

  const complete: ExtractedJobData[] = [];
  for (let i = 0; i < listings.length; i += 1) {
    const entry = mapped[i];
    if (!entry) {
      throw new Error(`Gemini batch response missing index ${i}.`);
    }
    complete.push(entry);
  }
  return complete;
}

/**
 * Extracts structured metadata for multiple listings in one Gemini API call,
 * mapping results back to input order via `index`. Automatically falls back
 * to single-item extraction if the batch response JSON or schema is invalid,
 * while rethrowing transport/quota errors (e.g., daily RPD exhaustion).
 */
export async function extractJobsBatchWithGemini(
  listings: RawJobListing[],
  deps?: ExtractJobDeps,
): Promise<ExtractedJobData[]> {
  if (listings.length === 0) {
    return [];
  }
  if (listings.length === 1) {
    return [await extractJobWithGemini(listings[0], deps)];
  }

  const client = deps?.client ?? createDefaultGeminiClient(deps?.apiKey);
  const contents = buildBatchExtractionPrompt(listings);
  const config: GenerateContentConfig = {
    systemInstruction: SYSTEM_INSTRUCTION,
    temperature: 0.1,
    responseMimeType: "application/json",
    responseSchema: GEMINI_BATCH_JOB_RESPONSE_SCHEMA,
  };

  const response = await callGeminiWithFallback({
    client,
    contents,
    config,
    deps,
    label: `Gemini batch extraction failed (${listings.length} jobs)`,
  });

  try {
    return parseAndValidateBatchGeminiResponse(response?.text, listings);
  } catch (parseError) {
    const reason =
      parseError instanceof Error ? parseError.message : String(parseError);
    console.warn(
      `[extractor] Batch parse/validation failed (${reason}); falling back to single-item extraction for ${listings.length} listings.`,
    );
    const results: ExtractedJobData[] = [];
    for (const listing of listings) {
      results.push(await extractJobWithGemini(listing, deps));
    }
    return results;
  }
}
