import type { ReactNode } from "react";
import { getSafeExternalUrl } from "./job-formatters";

export type BriefBlock =
  | { type: "heading"; level: 2 | 3; text: string }
  | { type: "unordered_list"; items: string[] }
  | { type: "ordered_list"; items: string[] }
  | { type: "paragraph"; text: string };

const KNOWN_SECTION_HEADING_REGEX =
  /^(?:about\s+(?:the\s+role|us|the\s+team|the\s+company|you)|role\s+overview|overview|the\s+opportunity|what\s+you(?:'ll|\s+will)\s+do|responsibilities|key\s+responsibilities|requirements|qualifications|must\s+haves|what\s+we(?:'re|\s+are)\s+looking\s+for|skills\s*(?:&|and)\s*(?:experience|tools)|nice\s+to\s+haves?|bonus\s+points|benefits(?:\s*(?:&|and)\s*perks)?|perks|compensation(?:\s*(?:&|and)\s*benefits)?|how\s+to\s+apply|location\s*(?:&|and)\s*schedule):?$/i;

function isLikelyPlainHeading(line: string, nextLine: string | undefined): boolean {
  if (line.length === 0 || line.length > 72) {
    return false;
  }
  if (/^[-*•▪◦]\s+/.test(line) || /^\d+[.)]\s+/.test(line)) {
    return false;
  }
  if (KNOWN_SECTION_HEADING_REGEX.test(line)) {
    return true;
  }
  if (line.endsWith(":") && !/[.!?]$/.test(line.slice(0, -1)) && line.split(/\s+/).length <= 8) {
    return true;
  }
  if (
    nextLine !== undefined &&
    (/^[-*•▪◦]\s+/.test(nextLine) || /^\d+[.)]\s+/.test(nextLine)) &&
    !/[.,;!?]$/.test(line) &&
    line.split(/\s+/).length <= 7
  ) {
    return true;
  }
  return false;
}

function splitDenseParagraph(text: string): string[] {
  if (text.length <= 420) {
    return [text];
  }

  const sentences = text.split(/(?<=[.!?])\s+(?=[A-Z0-9])/);
  if (sentences.length <= 2) {
    return [text];
  }

  const chunks: string[] = [];
  let current: string[] = [];
  let currentLen = 0;

  for (const sentence of sentences) {
    current.push(sentence);
    currentLen += sentence.length;
    if (current.length >= 3 || currentLen >= 340) {
      chunks.push(current.join(" "));
      current = [];
      currentLen = 0;
    }
  }

  if (current.length > 0) {
    chunks.push(current.join(" "));
  }

  return chunks;
}

export function parseJobBriefBlocks(rawText: string): BriefBlock[] {
  const normalized = rawText
    .replace(/\r\n?/g, "\n")
    .replace(/\u00a0/g, " ")
    .trim();

  if (!normalized) {
    return [];
  }

  const lines = normalized.split("\n");
  const blocks: BriefBlock[] = [];
  let paragraphLines: string[] = [];
  let listType: "unordered_list" | "ordered_list" | null = null;
  let listItems: string[] = [];

  const flushParagraph = () => {
    if (paragraphLines.length === 0) return;
    const joined = paragraphLines.join(" ").replace(/\s+/g, " ").trim();
    if (joined) {
      for (const chunk of splitDenseParagraph(joined)) {
        blocks.push({ type: "paragraph", text: chunk });
      }
    }
    paragraphLines = [];
  };

  const flushList = () => {
    if (!listType || listItems.length === 0) return;
    blocks.push({ type: listType, items: listItems });
    listType = null;
    listItems = [];
  };

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();

    if (!trimmed) {
      flushParagraph();
      flushList();
      continue;
    }

    const mdHeadingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (mdHeadingMatch) {
      flushParagraph();
      flushList();
      const level = mdHeadingMatch[1].length <= 2 ? 2 : 3;
      blocks.push({
        type: "heading",
        level,
        text: mdHeadingMatch[2].replace(/\s*#+\s*$/, "").trim(),
      });
      continue;
    }

    const unorderedMatch = trimmed.match(/^[-*•▪◦]\s+(.+)$/);
    if (unorderedMatch) {
      flushParagraph();
      if (listType && listType !== "unordered_list") {
        flushList();
      }
      listType = "unordered_list";
      listItems.push(unorderedMatch[1].trim());
      continue;
    }

    const orderedMatch = trimmed.match(/^\d+[.)]\s+(.+)$/);
    if (orderedMatch) {
      flushParagraph();
      if (listType && listType !== "ordered_list") {
        flushList();
      }
      listType = "ordered_list";
      listItems.push(orderedMatch[1].trim());
      continue;
    }

    const nextNonEmpty = lines
      .slice(i + 1)
      .map((l) => l.trim())
      .find(Boolean);

    if (isLikelyPlainHeading(trimmed, nextNonEmpty)) {
      flushParagraph();
      flushList();
      blocks.push({
        type: "heading",
        level: 3,
        text: trimmed.replace(/:$/, "").trim(),
      });
      continue;
    }

    if (listType !== null) {
      flushList();
    }

    paragraphLines.push(trimmed);
  }

  flushParagraph();
  flushList();

  return blocks;
}

const INLINE_TOKEN_REGEX =
  /(\*\*[^*]+?\*\*|__[^_]+?__|`[^`]+?`|\[[^\]]+?\]\([^)]+?\)|\*[^*\s][^*]*?\*)/g;

export function renderInlineMarkdown(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyCounter = 0;

  INLINE_TOKEN_REGEX.lastIndex = 0;
  while ((match = INLINE_TOKEN_REGEX.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    const key = `inline-${keyCounter++}`;

    if (
      (token.startsWith("**") && token.endsWith("**")) ||
      (token.startsWith("__") && token.endsWith("__"))
    ) {
      parts.push(
        <strong key={key} className="font-semibold text-[#0F172A]">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(
        <code
          key={key}
          className="rounded bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-[12px] text-[#0F172A]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("[")) {
      const linkMatch = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      const safeHref = linkMatch ? getSafeExternalUrl(linkMatch[2].trim()) : null;
      if (linkMatch && safeHref) {
        parts.push(
          <a
            key={key}
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-[#1D4ED8] underline decoration-[#BFDBFE] underline-offset-2 hover:text-[#1E40AF]"
          >
            {linkMatch[1]}
          </a>,
        );
      } else {
        parts.push(token);
      }
    } else if (token.startsWith("*") && token.endsWith("*")) {
      parts.push(
        <em key={key} className="italic">
          {token.slice(1, -1)}
        </em>,
      );
    } else {
      parts.push(token);
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return parts;
}

export function FormattedJobBrief({ text }: { text: string }) {
  const blocks = parseJobBriefBlocks(text);

  if (blocks.length === 0) {
    return null;
  }

  return (
    <div className="max-w-[65ch] space-y-3 text-[13.5px] leading-[1.65] text-[#334155] sm:space-y-4 sm:text-[14px] sm:leading-[1.7]">
      {blocks.map((block, index) => {
        const key = `brief-block-${index}`;

        if (block.type === "heading") {
          return block.level === 2 ? (
            <h4
              key={key}
              className="border-b border-[#E2E8F0] pb-1.5 pt-3 text-[15px] font-semibold tracking-tight text-[#0F172A] first:pt-0"
            >
              {renderInlineMarkdown(block.text)}
            </h4>
          ) : (
            <h5
              key={key}
              className="pt-2 text-[13px] font-semibold uppercase tracking-wide text-[#0F172A] first:pt-0"
            >
              {renderInlineMarkdown(block.text)}
            </h5>
          );
        }

        if (block.type === "unordered_list") {
          return (
            <ul key={key} className="space-y-2 pl-1">
              {block.items.map((item, itemIdx) => (
                <li
                  key={`${key}-li-${itemIdx}`}
                  className="flex items-start gap-2.5"
                >
                  <span
                    aria-hidden="true"
                    className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#1D4ED8]/70"
                  />
                  <span>{renderInlineMarkdown(item)}</span>
                </li>
              ))}
            </ul>
          );
        }

        if (block.type === "ordered_list") {
          return (
            <ol key={key} className="list-decimal space-y-2 pl-5 marker:font-mono marker:text-xs marker:text-[#64748B]">
              {block.items.map((item, itemIdx) => (
                <li key={`${key}-ol-${itemIdx}`} className="pl-1">
                  {renderInlineMarkdown(item)}
                </li>
              ))}
            </ol>
          );
        }

        return <p key={key}>{renderInlineMarkdown(block.text)}</p>;
      })}
    </div>
  );
}
