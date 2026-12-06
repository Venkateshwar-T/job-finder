import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PublicMeta } from "@/db/queries";
import { FilterBar } from "@/components/FilterBar";
import { DEFAULT_FILTERS, type JobBoardFilters } from "@/components/job-formatters";

const SAMPLE_META: PublicMeta = {
  totalActive: 10,
  hiddenAiCount: 4,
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

  it("toggles aiOnly and hiddenAiOnly as symmetrically mutually exclusive modes", () => {
    const runClick = (filters: JobBoardFilters, buttonLabel: string) => {
      const onUpdateFilters = vi.fn();
      const tree = FilterBar({
        filters,
        meta: SAMPLE_META,
        onSearchChange: vi.fn(),
        onUpdateFilters,
        onResetFilters: vi.fn(),
      });
      const btn = findButtonByText(tree, buttonLabel);
      btn.props.onClick?.();
      return onUpdateFilters;
    };

    // Turning on aiOnly clears hiddenAiOnly
    const turnOnAi = runClick(
      { ...DEFAULT_FILTERS, aiOnly: false, hiddenAiOnly: true },
      "AI Skills Required",
    );
    expect(turnOnAi).toHaveBeenCalledWith({
      aiOnly: true,
      hiddenAiOnly: false,
    });

    // Turning off aiOnly only clears aiOnly
    const turnOffAi = runClick(
      { ...DEFAULT_FILTERS, aiOnly: true, hiddenAiOnly: false },
      "AI Skills Required",
    );
    expect(turnOffAi).toHaveBeenCalledWith({ aiOnly: false });

    // Turning on hiddenAiOnly clears aiOnly
    const turnOnHidden = runClick(
      { ...DEFAULT_FILTERS, aiOnly: true, hiddenAiOnly: false },
      "Hidden AI in Description",
    );
    expect(turnOnHidden).toHaveBeenCalledWith({
      hiddenAiOnly: true,
      aiOnly: false,
    });

    // Turning off hiddenAiOnly only clears hiddenAiOnly
    const turnOffHidden = runClick(
      { ...DEFAULT_FILTERS, aiOnly: false, hiddenAiOnly: true },
      "Hidden AI in Description",
    );
    expect(turnOffHidden).toHaveBeenCalledWith({ hiddenAiOnly: false });
  });
});
