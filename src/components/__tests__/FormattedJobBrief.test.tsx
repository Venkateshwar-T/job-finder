import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  FormattedJobBrief,
  parseJobBriefBlocks,
} from "@/components/FormattedJobBrief";

describe("FormattedJobBrief", () => {
  it("parses Markdown headings, ATS plain headings, lists, and splits dense paragraphs", () => {
    const longParagraph = [
      "First sentence describing the short-form video team and its creative ambitions across global launch campaigns.",
      "Second sentence explaining how editors collaborate with creative directors and performance marketers every week.",
      "Third sentence covering AI workflow experimentation across Runway, Kling, and automated captioning pipelines.",
      "Fourth sentence noting flexible collaboration across IST and European overlap hours for remote producers.",
    ].join(" ");

    const raw = [
      "## About the Role",
      longParagraph,
      "",
      "Responsibilities:",
      "- Edit 15–30 reels per month with *Runway* and **CapCut**",
      "- Manage `9:16` exports and hook pacing",
      "",
      "How We Work",
      "1. Morning creative sync",
      "2. Async frame-accurate review",
    ].join("\n");

    const blocks = parseJobBriefBlocks(raw);
    expect(blocks[0]).toEqual({ type: "heading", level: 2, text: "About the Role" });
    expect(blocks.filter((b) => b.type === "paragraph").length).toBeGreaterThanOrEqual(2);
    expect(blocks).toContainEqual({
      type: "heading",
      level: 3,
      text: "Responsibilities",
    });
    expect(blocks).toContainEqual({
      type: "unordered_list",
      items: [
        "Edit 15–30 reels per month with *Runway* and **CapCut**",
        "Manage `9:16` exports and hook pacing",
      ],
    });
    expect(blocks).toContainEqual({
      type: "ordered_list",
      items: ["Morning creative sync", "Async frame-accurate review"],
    });
  });

  it("renders bold, code, italic, safe HTTPS links, and blocks unsafe javascript: links", () => {
    const html = renderToStaticMarkup(
      createElement(FormattedJobBrief, {
        text: [
          "### Studio Stack",
          "- Use **Premiere Pro** with `ffmpeg` presets",
          "- Portfolio guidelines at [Studio Brief](https://ateliermotion.co/brief)",
          "- Bad [Link](javascript:alert(1)) stays plain text",
        ].join("\n"),
      }),
    );

    expect(html).toContain("<h5");
    expect(html).toContain("<ul");
    expect(html).toContain("<strong");
    expect(html).toContain("<code");
    expect(html).toContain('href="https://ateliermotion.co/brief"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).not.toContain('href="javascript:');
    expect(html).toContain("Bad [Link](javascript:alert(1)) stays plain text");
  });
});
