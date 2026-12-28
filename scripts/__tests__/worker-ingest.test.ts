import { describe, expect, it } from "vitest";
import { getFatalIngestionFailureReason } from "../worker-ingest";

describe("getFatalIngestionFailureReason", () => {
  it("returns null for clean runs or isolated flaky feed/listing errors", () => {
    expect(
      getFatalIngestionFailureReason({
        preFiltered: 40,
        llmExtracted: 38,
        errors: [
          { sourceId: "src-1", message: "HTTP 503 Service Unavailable" },
          { sourceId: "src-2", message: "HTTP 403 Forbidden from random RSS feed" },
        ],
      }),
    ).toBeNull();
  });

  it("fails on Gemini API_KEY_INVALID even if some jobs succeeded", () => {
    const reason = getFatalIngestionFailureReason({
      preFiltered: 20,
      llmExtracted: 5,
      errors: [
        {
          sourceId: "src-gh",
          message:
            'Gemini extraction failed: {"error":{"code":400,"message":"API key not valid.","details":[{"reason":"API_KEY_INVALID"}]}}',
        },
      ],
    });
    expect(reason).toMatch(/Authentication\/API key failure/i);
  });

  it("fails on SerpApi or JSearch auth errors", () => {
    expect(
      getFatalIngestionFailureReason({
        preFiltered: 10,
        llmExtracted: 10,
        errors: [
          {
            sourceId: "src-serp",
            message: 'SerpApi error for "AI Video": Invalid API key.',
          },
        ],
      }),
    ).toMatch(/Authentication\/API key failure/i);

    expect(
      getFatalIngestionFailureReason({
        preFiltered: 10,
        llmExtracted: 10,
        errors: [
          {
            sourceId: "src-js",
            message: "JSearch fetch failed with HTTP 403 Forbidden",
          },
        ],
      }),
    ).toMatch(/Authentication\/API key failure/i);
  });

  it("fails when preFiltered > 0 and 100% of extractions fail", () => {
    const reason = getFatalIngestionFailureReason({
      preFiltered: 63,
      llmExtracted: 0,
      errors: [{ sourceId: "src-1", message: "Network timeout" }],
    });
    expect(reason).toMatch(/All 63 pre-filtered listing\(s\) failed extraction/i);
  });
});
