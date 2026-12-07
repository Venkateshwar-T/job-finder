import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PublicMeta } from "@/db/queries";
import { FilterBar } from "@/components/FilterBar";
import { DEFAULT_FILTERS, type JobBoardFilters } from "@/components/job-formatters";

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

function collectElements(
  node: ReactNode,
  predicate: (el: ReactElement<Record<string, unknown>>) => boolean,
  found: Array<ReactElement<Record<string, unknown>>> = [],
): Array<ReactElement<Record<string, unknown>>> {
  if (Array.isArray(node)) {
    for (const child of node) {
      collectElements(child, predicate, found);
    }
    return found;
  }
  if (!isValidElement(node)) {
    return found;
  }
  const el = node as ReactElement<Record<string, unknown>>;
  if (predicate(el)) {
    found.push(el);
  }
  if (el.props && "children" in el.props) {
    collectElements(el.props.children as ReactNode, predicate, found);
  }
  return found;
}

function getTextContent(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(getTextContent).join("");
  }
  if (isValidElement(node)) {
    const props = node.props as { children?: ReactNode };
    return getTextContent(props.children);
  }
  return "";
}

function findButtonByText(
  root: ReactNode,
  text: string,
): ReactElement<{ onClick?: () => void }> {
  const buttons = collectElements(root, (el) => el.type === "button");
  const match = buttons.find((btn) => getTextContent(btn).includes(text));
  if (!match) {
    throw new Error(`Button containing "${text}" not found`);
  }
  return match as ReactElement<{ onClick?: () => void }>;
}

describe("FilterBar", () => {
  it("renders an extra option for active filters.aiTool missing from meta.topAiTools without duplicating existing tools", () => {
    const missingToolHtml = renderToStaticMarkup(
      createElement(FilterBar, {
        filters: { ...DEFAULT_FILTERS, aiTool: "Pika" },
        meta: SAMPLE_META,
        onSearchChange: vi.fn(),
        onUpdateFilters: vi.fn(),
        onResetFilters: vi.fn(),
      }),
    );

    expect(missingToolHtml).toContain('<option value="Pika" selected="">Pika</option>');
    expect(missingToolHtml).toContain('<option value="Runway">Runway (8)</option>');

    const existingToolHtml = renderToStaticMarkup(
      createElement(FilterBar, {
        filters: { ...DEFAULT_FILTERS, aiTool: "Runway" },
        meta: SAMPLE_META,
        onSearchChange: vi.fn(),
        onUpdateFilters: vi.fn(),
        onResetFilters: vi.fn(),
      }),
    );

    const runwayOptionMatches = existingToolHtml.match(/value="Runway"/g) ?? [];
    expect(runwayOptionMatches).toHaveLength(1);
  });

  it("updates category counts when region changes, omits Best Match, keeps fixed search width, padded select chevrons, and hides Reset when only region is active", () => {
    const regionOnlyHtml = renderToStaticMarkup(
      createElement(FilterBar, {
        filters: { ...DEFAULT_FILTERS, region: "india" },
        meta: SAMPLE_META,
        onSearchChange: vi.fn(),
        onUpdateFilters: vi.fn(),
        onResetFilters: vi.fn(),
      }),
    );

    expect(regionOnlyHtml).toContain("sticky top-0");
    expect(regionOnlyHtml).toContain("All Regions");
    expect(regionOnlyHtml).toContain("India");
    expect(regionOnlyHtml).toContain(">3<");
    expect(regionOnlyHtml).toContain("Global Remote");
    expect(regionOnlyHtml).toContain('aria-pressed="true"');
    expect(regionOnlyHtml).toContain("AI Video &amp; Gen");
    expect(regionOnlyHtml).toContain("Video &amp; Reels");
    // All Roles badge and category badges reflect India counts (3, 1, 2) instead of global counts (10, 5, 5)
    expect(regionOnlyHtml).toMatch(/All Roles<\/span><span[^>]*>3<\/span>/);
    expect(regionOnlyHtml).toMatch(/AI Video &amp; Gen<\/span><span[^>]*>1<\/span>/);
    expect(regionOnlyHtml).toMatch(/Video &amp; Reels<\/span><span[^>]*>2<\/span>/);
    // Custom select right padding for chevron + no Best Match
    expect(regionOnlyHtml).toContain("appearance-none");
    expect(regionOnlyHtml).toContain("pr-8");
    expect(regionOnlyHtml).toContain("right-2.5");
    expect(regionOnlyHtml).not.toContain("Best Match");
    // Fixed search bar width and single placeholder without bloated top-bar Reset button
    expect(regionOnlyHtml).toContain("sm:w-[270px] md:w-[300px]");
    expect(regionOnlyHtml).toContain('placeholder="Search roles, companies, or tools..."');
    expect(regionOnlyHtml).not.toContain('aria-label="Reset filters"');
    expect(regionOnlyHtml).not.toContain("Clear filters");
    expect(regionOnlyHtml).not.toContain("AI Skills Required");
    expect(regionOnlyHtml).not.toContain("Hidden AI in Description");

    const withSecondaryFilterHtml = renderToStaticMarkup(
      createElement(FilterBar, {
        filters: { ...DEFAULT_FILTERS, region: "global_remote", workMode: "remote" },
        meta: SAMPLE_META,
        onSearchChange: vi.fn(),
        onUpdateFilters: vi.fn(),
        onResetFilters: vi.fn(),
      }),
    );
    expect(withSecondaryFilterHtml).toContain("Clear filters");
    expect(withSecondaryFilterHtml).toMatch(/All Roles<\/span><span[^>]*>5<\/span>/);
    expect(withSecondaryFilterHtml).toMatch(/AI Video &amp; Gen<\/span><span[^>]*>3<\/span>/);
  });
});
