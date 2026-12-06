import { describe, expect, it } from "vitest";

describe("workspace setup", () => {
  it("resolves environment defaults cleanly", () => {
    expect(process.env.GEMINI_MODEL ?? "gemini-flash-3.5-lite").toBeTruthy();
  });
});
