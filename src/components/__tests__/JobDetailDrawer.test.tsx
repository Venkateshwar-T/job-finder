import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  JobDetailDrawer,
  clearScheduledTimer,
  restoreFocusElement,
} from "@/components/JobDetailDrawer";
import type { PublicJobCardData } from "@/components/job-formatters";

const SAMPLE_JOB: PublicJobCardData = {
  id: "11111111-1111-1111-1111-111111111111",
  title: "Senior AI Video Editor",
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
  experienceLevel: "senior",
  salary: null,
  requirements: ["Premiere Pro"],
  summary: "Lead AI video workflows.",
  applyUrl: "https://ateliermotion.co/jobs/1",
  postedAt: "2026-12-06T12:00:00.000Z",
  firstSeenAt: "2026-12-06T12:00:00.000Z",
  rankScore: 95,
};

describe("JobDetailDrawer", () => {
  it("clearScheduledTimer clears active timer ids and resets the ref to null", () => {
    const clearFn = vi.fn();
    const timerRef: { current: number | null } = { current: 42 };

    clearScheduledTimer(timerRef, clearFn);
    expect(clearFn).toHaveBeenCalledWith(42);
    expect(timerRef.current).toBeNull();

    clearScheduledTimer(timerRef, clearFn);
    expect(clearFn).toHaveBeenCalledTimes(1);
  });

  it("restoreFocusElement focuses connected elements and skips null or disconnected elements", () => {
    const focusConnected = vi.fn();
    restoreFocusElement({
      isConnected: true,
      focus: focusConnected,
    } as unknown as HTMLElement);
    expect(focusConnected).toHaveBeenCalledTimes(1);

    const focusDisconnected = vi.fn();
    restoreFocusElement({
      isConnected: false,
      focus: focusDisconnected,
    } as unknown as HTMLElement);
    expect(focusDisconnected).not.toHaveBeenCalled();

    expect(() => restoreFocusElement(null)).not.toThrow();
  });

  it("renders null when closed and accessible dialog markup when open", () => {
    const closedHtml = renderToStaticMarkup(
      createElement(JobDetailDrawer, {
        selectedJob: null,
        onClose: vi.fn(),
      }),
    );
    expect(closedHtml).toBe("");

    const openHtml = renderToStaticMarkup(
      createElement(JobDetailDrawer, {
        selectedJob: SAMPLE_JOB,
        onClose: vi.fn(),
      }),
    );
    expect(openHtml).toContain('role="dialog"');
    expect(openHtml).toContain('aria-label="Close role details"');
    expect(openHtml).toContain("Senior AI Video Editor");
  });
});
