import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PublicMeta } from "@/db/queries";
import { FilterBar } from "@/components/FilterBar";
import { DEFAULT_FILTERS } from "@/components/job-formatters";

const SAMPLE_META: PublicMeta = {
  totalActive: 10,
  hiddenAiCount: 4,
  indiaCount: 3,
  regionCounts: {
    india: {
      totalActive: 3,
      roleCategories: {
        ai_video_editor: 1,
        video_editor: 2,
      },
    },
    global_remote: {
      totalActive: 5,
      roleCategories: {
        ai_video_editor: 3,
        video_editor: 2,
      },
    },
  },
  roleCategories: {
    ai_video_editor: 5,
    video_editor: 5,
  },
  workModes: { remote: 10 },
  employmentTypes: { full_time: 10 },
  topAiTools: [
    { value: "Runway", count: 8 },
    { value: "ComfyUI", count: 3 },
  ],
};

describe("FilterBar", () => {
  it("updates category counts when region changes and omits the secondary Filters panel, Reset button, and Best Match", () => {
    const indiaHtml = renderToStaticMarkup(
      createElement(FilterBar, {
        filters: { ...DEFAULT_FILTERS, region: "india" },
        meta: SAMPLE_META,
        onSearchChange: vi.fn(),
        onUpdateFilters: vi.fn(),
      }),
    );

    expect(indiaHtml).toContain("sticky top-0");
    expect(indiaHtml).toContain("All Regions");
    expect(indiaHtml).toContain("India");
    expect(indiaHtml).toContain(">3<");
    expect(indiaHtml).toContain("Global Remote");
    expect(indiaHtml).toContain('aria-pressed="true"');
    expect(indiaHtml).toMatch(/All Roles<\/span><span[^>]*>3<\/span>/);
    expect(indiaHtml).toMatch(/AI Video<\/span><span[^>]*>1<\/span>/);
    expect(indiaHtml).toMatch(/Video Editing<\/span><span[^>]*>2<\/span>/);
    expect(indiaHtml).not.toContain("Content Creators");
    expect(indiaHtml).not.toContain("Social &amp; Marketing");
    expect(indiaHtml).not.toContain("Photography");
    expect(indiaHtml).toContain("appearance-none");
    expect(indiaHtml).toContain("pr-8");
    expect(indiaHtml).toContain("right-2.5");
    expect(indiaHtml).toContain("min-w-0 flex-1");
    expect(indiaHtml).toContain('placeholder="Search roles, companies, or tools..."');

    expect(indiaHtml).not.toContain("All Work Modes");
    expect(indiaHtml).not.toContain("All Job Types");
    expect(indiaHtml).not.toContain("Salary Disclosed");
    expect(indiaHtml).not.toContain("Best Match");
    expect(indiaHtml).not.toContain("Clear filters");
    expect(indiaHtml).not.toContain("AI Skills Required");
    expect(indiaHtml).not.toContain("Hidden AI in Description");

    const globalHtml = renderToStaticMarkup(
      createElement(FilterBar, {
        filters: { ...DEFAULT_FILTERS, region: "global_remote" },
        meta: SAMPLE_META,
        onSearchChange: vi.fn(),
        onUpdateFilters: vi.fn(),
      }),
    );
    expect(globalHtml).toMatch(/All Roles<\/span><span[^>]*>5<\/span>/);
    expect(globalHtml).toMatch(/AI Video<\/span><span[^>]*>3<\/span>/);
    expect(globalHtml).toMatch(/Video Editing<\/span><span[^>]*>2<\/span>/);
  });
});
