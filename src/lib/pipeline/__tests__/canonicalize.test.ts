import { describe, expect, it } from "vitest";
import {
  canonicalizeUrl,
  computeContentHash,
  computeFingerprint,
} from "../canonicalize";

describe("canonicalizeUrl", () => {
  it("strips tracking params while preserving functional params, lowercasing hostname, and trimming trailing slash", () => {
    const input =
      "https://Boards.Greenhouse.IO/studio-alpha/jobs/123/?utm_source=linkedin&utm_medium=social&ref=remoteok&source=feed&fbclid=fb123&gclid=gc123&trk=abc&mc_cid=m1&mc_eid=m2&gh_jid=98765&id=42";

    expect(canonicalizeUrl(input)).toBe(
      "https://boards.greenhouse.io/studio-alpha/jobs/123?gh_jid=98765&id=42",
    );
  });

  it("strips case-insensitive utm_* parameters and removes fragments", () => {
    const input =
      "HTTPS://Example.COM/careers/video-editor/?UTM_CAMPAIGN=spring&gh_jid=555#apply";

    expect(canonicalizeUrl(input)).toBe(
      "https://example.com/careers/video-editor?gh_jid=555",
    );
  });

  it("resolves relative URLs when baseUrl is provided", () => {
    expect(
      canonicalizeUrl(
        "/jobs/video-editor/?utm_source=newsletter&id=42",
        "https://STUDIO.Example.com/careers/",
      ),
    ).toBe("https://studio.example.com/jobs/video-editor?id=42");
  });

  it("returns null for relative URLs without baseUrl and for invalid or non-http(s) URLs without throwing", () => {
    expect(canonicalizeUrl("")).toBeNull();
    expect(canonicalizeUrl("   ")).toBeNull();
    expect(canonicalizeUrl("not a url")).toBeNull();
    expect(canonicalizeUrl("/relative/path")).toBeNull();
    expect(canonicalizeUrl("javascript:void(0)")).toBeNull();
    expect(canonicalizeUrl("mailto:jobs@example.com")).toBeNull();
    expect(canonicalizeUrl("data:text/html,<h1>Hi</h1>")).toBeNull();
    expect(canonicalizeUrl("/jobs/123", "javascript:void(0)")).toBeNull();
  });
});

describe("computeFingerprint", () => {
  it("normalizes company legal suffixes, title parentheticals/brackets, and punctuation", () => {
    const fp1 = computeFingerprint(
      "Studio Alpha, Inc.",
      "Video Editor (Remote)",
      "remote",
    );
    const fp2 = computeFingerprint(
      "Studio Alpha",
      "Video Editor [Urgent]",
      "remote",
    );

    expect(fp1).toMatch(/^[a-f0-9]{64}$/);
    expect(fp1).toBe(fp2);
    expect(
      computeFingerprint("Acme L.L.C.", "Motion Designer (US/EU)", "hybrid"),
    ).toBe(computeFingerprint("Acme Co., Ltd.", "Motion Designer", "hybrid"));
  });

  it("produces different fingerprints when workMode, company, or core title differ", () => {
    const remoteFp = computeFingerprint("Studio Alpha", "Video Editor", "remote");
    const onsiteFp = computeFingerprint("Studio Alpha", "Video Editor", "onsite");
    const otherRoleFp = computeFingerprint(
      "Studio Alpha",
      "Motion Designer",
      "remote",
    );
    const otherCompanyFp = computeFingerprint(
      "Studio Beta LLC",
      "Video Editor",
      "remote",
    );

    expect(remoteFp).not.toBe(onsiteFp);
    expect(remoteFp).not.toBe(otherRoleFp);
    expect(remoteFp).not.toBe(otherCompanyFp);
  });
});

describe("computeContentHash", () => {
  it("returns a deterministic SHA-256 hex digest and normalizes surrounding whitespace", () => {
    const h1 = computeContentHash(
      "  Video Editor  ",
      "Edit short-form clips\n  with Runway and Kling.",
    );
    const h2 = computeContentHash(
      "Video Editor",
      "Edit short-form clips with Runway and Kling.",
    );
    const h3 = computeContentHash(
      "Video Editor",
      "Edit short-form clips with Premiere Pro.",
    );

    expect(h1).toMatch(/^[a-f0-9]{64}$/);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
  });
});
