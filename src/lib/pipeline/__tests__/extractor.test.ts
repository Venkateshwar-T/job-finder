import { Type, type Schema } from "@google/genai";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RawJobListing } from "../types";
import {
  DEFAULT_GEMINI_FALLBACK_MODELS,
  DEFAULT_GEMINI_MODEL,
  ExtractedJobSchema,
  extractJobWithGemini,
  extractJobsBatchWithGemini,
  getGeminiModelChain,
  getGeminiModelName,
  type GeminiGenerateFn,
} from "../extractor";

function makeListing(overrides: Partial<RawJobListing> = {}): RawJobListing {
  return {
    title: "Video Editor",
    companyName: "Studio Frame",
    companyWebsite: "https://studioframe.example.com",
    applyUrl: "https://studioframe.example.com/jobs/1",
    locationRaw: "Remote (US)",
    workModeHint: "remote",
    employmentTypeHint: "full_time",
    descriptionText:
      "We are looking for a creative Video Editor to edit short-form and long-form brand films using Runway Gen-3, runway, heygen, and comfy ui.",
    ...overrides,
  };
}

function makeValidPayload(overrides: Record<string, unknown> = {}) {
  return {
    isRelevantCreativeRole: true,
    roleCategory: "video_editor",
    employmentType: "full_time",
    workMode: "remote",
    locationRaw: "Remote (US)",
    regionTags: ["US", "Global Remote"],
    experienceLevel: "mid",
    salaryMin: 75000,
    salaryMax: 95000,
    salaryCurrency: "usd",
    salaryPeriod: "year",
    companyName: "Studio Frame",
    companyWebsite: "https://studioframe.example.com",
    aiTools: ["runway", "Runway Gen-3", "heygen", "comfy ui"],
    aiMentionSource: "description_only",
    requirements: [
      "3+ years of commercial video editing",
      "Hands-on workflow with Runway and HeyGen",
    ],
    summary:
      "Remote full-time Video Editor producing brand films with Runway, HeyGen, and ComfyUI.",
    relevanceScore: 92,
    ...overrides,
  };
}

describe("getGeminiModelName", () => {
  const originalGeminiModel = process.env.GEMINI_MODEL;

  afterEach(() => {
    if (originalGeminiModel === undefined) {
      delete process.env.GEMINI_MODEL;
    } else {
      process.env.GEMINI_MODEL = originalGeminiModel;
    }
  });

  it("defaults to gemini-3.5-flash-lite with gemini-3.1-flash-lite fallback", () => {
    delete process.env.GEMINI_MODEL;
    delete process.env.GEMINI_FALLBACK_MODELS;
    expect(DEFAULT_GEMINI_MODEL).toBe("gemini-3.5-flash-lite");
    expect(DEFAULT_GEMINI_FALLBACK_MODELS).toEqual(["gemini-3.1-flash-lite"]);
    expect(getGeminiModelName()).toBe("gemini-3.5-flash-lite");
    expect(getGeminiModelChain()).toEqual([
      "gemini-3.5-flash-lite",
      "gemini-3.1-flash-lite",
    ]);
  });

  it("respects GEMINI_MODEL environment override", () => {
    process.env.GEMINI_MODEL = "gemini-3.1-flash-lite";
    expect(getGeminiModelName()).toBe("gemini-3.1-flash-lite");
    expect(getGeminiModelChain()).toEqual(["gemini-3.1-flash-lite"]);
  });
});

describe("extractJobWithGemini", () => {
  it("parses valid structured JSON, detects description_only AI mention, and normalizes AI tools", async () => {
    const mockClient = vi.fn<GeminiGenerateFn>(async () => ({
      text: JSON.stringify(makeValidPayload()),
    }));

    const result = await extractJobWithGemini(makeListing(), {
      client: mockClient,
      retryDelayMs: 0,
    });

    expect(mockClient).toHaveBeenCalledTimes(1);
    const callArgs = mockClient.mock.calls[0][0];
    expect(callArgs.model).toBe(getGeminiModelName());
    expect(callArgs.config.responseMimeType).toBe("application/json");
    expect(callArgs.config.responseSchema).toBeDefined();

    expect(result.isRelevantCreativeRole).toBe(true);
    expect(result.roleCategory).toBe("video_editor");
    expect(result.aiMentionSource).toBe("description_only");
    expect(result.aiTools).toEqual(["Runway", "HeyGen", "ComfyUI"]);
    expect(result.salaryCurrency).toBe("USD");
    expect(result.relevanceScore).toBe(92);
    expect(ExtractedJobSchema.safeParse(result).success).toBe(true);
  });

  it("accepts isRelevantCreativeRole: false for non-creative sales roles mentioning video editors", async () => {
    const listing = makeListing({
      title: "AI Sales Representative selling to video editors",
      descriptionText:
        "Outbound B2B account executive selling AI SaaS seats to video editors and creative agencies.",
    });

    const mockClient = vi.fn<GeminiGenerateFn>(async () => ({
      text: JSON.stringify(
        makeValidPayload({
          isRelevantCreativeRole: false,
          roleCategory: "other_creative",
          aiTools: ["ElevenLabs"],
          aiMentionSource: "title",
          relevanceScore: 10,
          summary:
            "B2B sales role targeting video editors rather than a creative production role.",
        }),
      ),
    }));

    const result = await extractJobWithGemini(listing, {
      client: mockClient,
      retryDelayMs: 0,
    });

    expect(result.isRelevantCreativeRole).toBe(false);
    expect(result.relevanceScore).toBe(10);
  });

  it("retries on transient 429 and 503 errors and succeeds on attempt 2", async () => {
    let attempt = 0;
    const rateLimitError = Object.assign(new Error("HTTP 429 Too Many Requests"), {
      status: 429,
    });

    const mockClient = vi.fn<GeminiGenerateFn>(async () => {
      attempt += 1;
      if (attempt === 1) {
        throw rateLimitError;
      }
      return { text: JSON.stringify(makeValidPayload()) };
    });

    const result = await extractJobWithGemini(makeListing(), {
      client: mockClient,
      maxRetries: 2,
      retryDelayMs: 0,
    });

    expect(mockClient).toHaveBeenCalledTimes(2);
    expect(result.isRelevantCreativeRole).toBe(true);

    let attempt503 = 0;
    const unavailableError = Object.assign(new Error("Service Unavailable"), {
      status: 503,
    });
    const mock503Client = vi.fn<GeminiGenerateFn>(async () => {
      attempt503 += 1;
      if (attempt503 === 1) {
        throw unavailableError;
      }
      return { text: JSON.stringify(makeValidPayload()) };
    });

    const result503 = await extractJobWithGemini(makeListing(), {
      client: mock503Client,
      maxRetries: 2,
      retryDelayMs: 0,
    });

    expect(mock503Client).toHaveBeenCalledTimes(2);
    expect(result503.companyName).toBe("Studio Frame");
  });

  it("throws a descriptive error after exhausting max retries on transient failures", async () => {
    const unavailableError = Object.assign(new Error("HTTP 503 Service Unavailable"), {
      status: 503,
    });
    const mockClient = vi.fn<GeminiGenerateFn>(async () => {
      throw unavailableError;
    });

    await expect(
      extractJobWithGemini(makeListing(), {
        client: mockClient,
        maxRetries: 2,
        retryDelayMs: 0,
        fallbackModels: [],
      }),
    ).rejects.toThrow(/after 3 attempts.*503/i);

    expect(mockClient).toHaveBeenCalledTimes(3);
  });

  it("falls back to gemini-3.1-flash-lite when primary model exhausts transient 503 retries", async () => {
    const calledModels: string[] = [];
    const mockClient = vi.fn<GeminiGenerateFn>(async (params) => {
      calledModels.push(params.model);
      if (params.model === DEFAULT_GEMINI_MODEL) {
        throw Object.assign(new Error("HTTP 503 Service Unavailable"), {
          status: 503,
        });
      }
      return { text: JSON.stringify(makeValidPayload()) };
    });

    const result = await extractJobWithGemini(makeListing(), {
      client: mockClient,
      maxRetries: 1,
      retryDelayMs: 0,
    });

    expect(calledModels).toEqual([
      "gemini-3.5-flash-lite",
      "gemini-3.5-flash-lite",
      "gemini-3.1-flash-lite",
    ]);
    expect(result.companyName).toBe("Studio Frame");
  });

  it("does not retry non-transient 400/401/403 errors", async () => {
    for (const status of [400, 401, 403]) {
      const nonRetryableError = Object.assign(
        new Error(`HTTP ${status} client error`),
        { status },
      );
      const mockClient = vi.fn<GeminiGenerateFn>(async () => {
        throw nonRetryableError;
      });

      await expect(
        extractJobWithGemini(makeListing(), {
          client: mockClient,
          maxRetries: 2,
          retryDelayMs: 0,
        }),
      ).rejects.toThrow(new RegExp(`HTTP ${status} client error`, "i"));

      expect(mockClient).toHaveBeenCalledTimes(1);
    }
  });

  it("applies exponential backoff (2000ms, 6000ms) by default across retries", async () => {
    vi.useFakeTimers();
    try {
      const delays: number[] = [];
      const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
      const transientError = Object.assign(new Error("HTTP 429"), {
        status: 429,
      });

      let calls = 0;
      const mockClient = vi.fn<GeminiGenerateFn>(async () => {
        calls += 1;
        if (calls < 3) {
          throw transientError;
        }
        return { text: JSON.stringify(makeValidPayload()) };
      });

      const promise = extractJobWithGemini(makeListing(), {
        client: mockClient,
        maxRetries: 2,
        fallbackModels: [],
      });

      await vi.advanceTimersByTimeAsync(2000);
      await vi.advanceTimersByTimeAsync(6000);
      const result = await promise;

      for (const call of setTimeoutSpy.mock.calls) {
        if (typeof call[1] === "number") {
          delays.push(call[1]);
        }
      }

      expect(mockClient).toHaveBeenCalledTimes(3);
      expect(delays).toEqual([2000, 6000]);
      expect(result.relevanceScore).toBe(92);
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });

  it("throws a descriptive error on empty, malformed non-JSON, or invalid schema output without retrying", async () => {
    const emptyClient = vi.fn<GeminiGenerateFn>(async () => ({
      text: "   ",
    }));
    await expect(
      extractJobWithGemini(makeListing(), {
        client: emptyClient,
        maxRetries: 2,
        retryDelayMs: 0,
      }),
    ).rejects.toThrow(/empty response/i);
    expect(emptyClient).toHaveBeenCalledTimes(1);

    const malformedClient = vi.fn<GeminiGenerateFn>(async () => ({
      text: "Here is the JSON: { invalid",
    }));

    await expect(
      extractJobWithGemini(makeListing(), {
        client: malformedClient,
        maxRetries: 2,
        retryDelayMs: 0,
      }),
    ).rejects.toThrow(/malformed JSON/i);
    expect(malformedClient).toHaveBeenCalledTimes(1);

    const invalidSchemaClient = vi.fn<GeminiGenerateFn>(async () => ({
      text: JSON.stringify({
        ...makeValidPayload(),
        roleCategory: "not_a_valid_category",
      }),
    }));

    await expect(
      extractJobWithGemini(makeListing(), {
        client: invalidSchemaClient,
        maxRetries: 2,
        retryDelayMs: 0,
      }),
    ).rejects.toThrow(/schema validation/i);
    expect(invalidSchemaClient).toHaveBeenCalledTimes(1);
  });

  it("truncates descriptions over 8,000 characters cleanly before calling Gemini", async () => {
    const head = "A".repeat(7_990);
    const tailMarker = "SECRET_TAIL_MARKER_BEYOND_8000";
    const longDescription = `${head}1234567890${tailMarker}`;
    expect(longDescription.length).toBeGreaterThan(8_000);

    const mockClient = vi.fn<GeminiGenerateFn>(async () => ({
      text: JSON.stringify(makeValidPayload()),
    }));

    await extractJobWithGemini(
      makeListing({ descriptionText: longDescription }),
      {
        client: mockClient,
        retryDelayMs: 0,
      },
    );

    const sentContents = mockClient.mock.calls[0][0].contents;
    expect(sentContents).not.toContain(tailMarker);
    const aRuns = sentContents.match(/A+/g) ?? [];
    expect(aRuns.some((run) => run.length === 7_990)).toBe(true);
    expect(sentContents).toContain("1234567890");
  });

  it("clamps relevanceScore to 0-100", async () => {
    const highClient = vi.fn<GeminiGenerateFn>(async () => ({
      text: JSON.stringify(makeValidPayload({ relevanceScore: 145 })),
    }));
    const highResult = await extractJobWithGemini(makeListing(), {
      client: highClient,
      retryDelayMs: 0,
    });
    expect(highResult.relevanceScore).toBe(100);

    const lowClient = vi.fn<GeminiGenerateFn>(async () => ({
      text: JSON.stringify(makeValidPayload({ relevanceScore: -15 })),
    }));
    const lowResult = await extractJobWithGemini(makeListing(), {
      client: lowClient,
      retryDelayMs: 0,
    });
    expect(lowResult.relevanceScore).toBe(0);
  });

  it("uses Type.INTEGER for salary fields, rounds decimal salaries, drops <= 0, and swaps inverted bounds", async () => {
    const mockClient = vi.fn<GeminiGenerateFn>(async () => ({
      text: JSON.stringify(
        makeValidPayload({
          salaryMin: 120000.6,
          salaryMax: 90000.4,
        }),
      ),
    }));

    const swappedResult = await extractJobWithGemini(makeListing(), {
      client: mockClient,
      retryDelayMs: 0,
    });

    const schemaProps = (
      mockClient.mock.calls[0][0].config.responseSchema as Schema | undefined
    )?.properties;
    expect(schemaProps?.salaryMin?.type).toBe(Type.INTEGER);
    expect(schemaProps?.salaryMax?.type).toBe(Type.INTEGER);

    expect(swappedResult.salaryMin).toBe(90000);
    expect(swappedResult.salaryMax).toBe(120001);

    const zeroNegClient = vi.fn<GeminiGenerateFn>(async () => ({
      text: JSON.stringify(
        makeValidPayload({
          salaryMin: 0,
          salaryMax: -500,
        }),
      ),
    }));
    const zeroNegResult = await extractJobWithGemini(makeListing(), {
      client: zeroNegClient,
      retryDelayMs: 0,
    });
    expect(zeroNegResult.salaryMin).toBeNull();
    expect(zeroNegResult.salaryMax).toBeNull();
  });

  it("only suppresses retries for anchored HTTP/status 4xx messages, not stray numbers like Job 404", async () => {
    let attempts = 0;
    const strayNumberTransientClient = vi.fn<GeminiGenerateFn>(async () => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error("Request timeout while extracting Job 404");
      }
      return { text: JSON.stringify(makeValidPayload()) };
    });

    const retriedResult = await extractJobWithGemini(makeListing(), {
      client: strayNumberTransientClient,
      maxRetries: 2,
      retryDelayMs: 0,
    });
    expect(strayNumberTransientClient).toHaveBeenCalledTimes(2);
    expect(retriedResult.companyName).toBe("Studio Frame");

    const anchoredClient = vi.fn<GeminiGenerateFn>(async () => {
      throw new Error("status: 403 Forbidden");
    });
    await expect(
      extractJobWithGemini(makeListing(), {
        client: anchoredClient,
        maxRetries: 2,
        retryDelayMs: 0,
      }),
    ).rejects.toThrow(/non-retryable error/i);
    expect(anchoredClient).toHaveBeenCalledTimes(1);
  });

  it("honors Gemini 429 retryDelay hint (+1s buffer, capped at 65s) when retryDelayMs is not overridden", async () => {
    vi.useFakeTimers();
    try {
      let attempts = 0;
      const client = vi.fn<GeminiGenerateFn>(async () => {
        attempts += 1;
        if (attempts === 1) {
          throw Object.assign(
            new Error(
              '{"error":{"code":429,"message":"Please retry in 12.4s.","status":"RESOURCE_EXHAUSTED","details":[{"retryDelay":"12s"}]}}',
            ),
            { status: 429 },
          );
        }
        return { text: JSON.stringify(makeValidPayload()) };
      });

      const promise = extractJobWithGemini(makeListing(), {
        client,
        maxRetries: 1,
      });

      await vi.advanceTimersByTimeAsync(13_399);
      expect(client).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(1);
      const result = await promise;
      expect(client).toHaveBeenCalledTimes(2);
      expect(result.companyName).toBe("Studio Frame");
    } finally {
      vi.useRealTimers();
    }
  });

  it("auto-enriches regionTags with 'India' when Indian cities, country, or INR appear", async () => {
    const client = vi.fn<GeminiGenerateFn>(async () => ({
      text: JSON.stringify(
        makeValidPayload({
          locationRaw: "Bengaluru / Remote",
          regionTags: ["APAC"],
        }),
      ),
    }));

    const result = await extractJobWithGemini(
      makeListing({
        title: "Senior Reels Video Editor",
        locationRaw: "Bengaluru, India",
      }),
      { client, retryDelayMs: 0 },
    );

    expect(result.regionTags).toEqual(["APAC", "India"]);
  });

  it("fails fast on daily free-tier RPD quota exhaustion without retrying", async () => {
    const client = vi.fn<GeminiGenerateFn>(async () => {
      throw new Error(
        '{"error":{"code":429,"message":"Generate content requests per day limit exceeded on Free Tier. Please retry in 13h6m.","status":"RESOURCE_EXHAUSTED","details":[{"retryDelay":"47175s"}]}}',
      );
    });

    await expect(
      extractJobWithGemini(makeListing(), { client, maxRetries: 2, retryDelayMs: 0 }),
    ).rejects.toThrow(/non-retryable error/i);
    expect(client).toHaveBeenCalledTimes(1);
  });
});

describe("extractJobsBatchWithGemini", () => {
  it("extracts multiple listings in a single call and maps out-of-order indices back to input order", async () => {
    const first = makeListing({
      title: "AI Video Editor",
      companyName: "Studio Alpha",
    });
    const second = makeListing({
      title: "YouTube Shorts Video Editor",
      companyName: "Studio Beta",
      locationRaw: "Remote (India)",
    });

    const client = vi.fn<GeminiGenerateFn>(async () => ({
      text: JSON.stringify([
        {
          index: 1,
          ...makeValidPayload({
            companyName: "Studio Beta",
            roleCategory: "video_editor",
            locationRaw: "Remote (India)",
            regionTags: ["India"],
            aiTools: ["CapCut"],
          }),
        },
        {
          index: 0,
          ...makeValidPayload({
            companyName: "Studio Alpha",
            roleCategory: "ai_video_editor",
            aiTools: ["Runway"],
            aiMentionSource: "title",
          }),
        },
      ]),
    }));

    const results = await extractJobsBatchWithGemini([first, second], {
      client,
      retryDelayMs: 0,
    });

    expect(client).toHaveBeenCalledTimes(1);
    expect(results).toHaveLength(2);
    expect(results[0].companyName).toBe("Studio Alpha");
    expect(results[0].roleCategory).toBe("ai_video_editor");
    expect(results[1].companyName).toBe("Studio Beta");
    expect(results[1].roleCategory).toBe("video_editor");
    expect(results[1].regionTags).toContain("India");
  });

  it("falls back to single-item extraction when batch JSON or schema validation fails", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const listings = [
      makeListing({ title: "AI Video Editor 1", companyName: "One" }),
      makeListing({ title: "Video Editor 2", companyName: "Two" }),
    ];

    let calls = 0;
    const client = vi.fn<GeminiGenerateFn>(async () => {
      calls += 1;
      if (calls === 1) {
        return { text: "[{ bad json" };
      }
      return {
        text: JSON.stringify(
          makeValidPayload({ companyName: calls === 2 ? "One" : "Two" }),
        ),
      };
    });

    const results = await extractJobsBatchWithGemini(listings, {
      client,
      retryDelayMs: 0,
    });

    expect(client).toHaveBeenCalledTimes(3);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(results.map((r) => r.companyName)).toEqual(["One", "Two"]);
    warnSpy.mockRestore();
  });

  it("fails fast without single-item fallback on daily quota exhaustion", async () => {
    const client = vi.fn<GeminiGenerateFn>(async () => {
      throw new Error(
        '{"error":{"code":429,"message":"Generate content requests per day limit exceeded on Free Tier."}}',
      );
    });

    await expect(
      extractJobsBatchWithGemini([makeListing(), makeListing({ title: "Second" })], {
        client,
        maxRetries: 2,
        retryDelayMs: 0,
      }),
    ).rejects.toThrow(/non-retryable error/i);
    expect(client).toHaveBeenCalledTimes(1);
  });
});
