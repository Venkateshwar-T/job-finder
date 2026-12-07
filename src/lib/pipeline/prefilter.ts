import * as cheerio from "cheerio";

interface SignalRule {
  label: string;
  pattern: RegExp;
}

const CREATIVE_ROLE_RULES: SignalRule[] = [
  { label: "video editor", pattern: /\b(?:ai\s+)?video\s+edit(?:or|ing)\b/i },
  { label: "ai video", pattern: /\b(?:ai|generative\s+ai|gen\s*ai)\s+video\b/i },
  { label: "video producer", pattern: /\bvideo\s+(?:producer|production|creator|specialist)\b/i },
  { label: "post-production", pattern: /\bpost[-\s]?production\b/i },
  { label: "premiere pro", pattern: /\bpremiere(?:\s+pro)?\b/i },
  { label: "after effects", pattern: /\bafter\s+effects\b/i },
  { label: "davinci resolve", pattern: /\bdavinci\s+resolve\b/i },
  { label: "final cut", pattern: /\bfinal\s+cut(?:\s+pro)?\b/i },
  { label: "short-form video", pattern: /\b(?:reels|youtube\s+shorts|tiktok\s+editor|youtube\s+editor|short[-\s]?form\s+(?:video|content|editor))\b/i },
  { label: "social media manager", pattern: /\bsocial\s+media\s+(?:manager|strategist|coordinator|specialist|lead|director|producer|creator|executive|handler)\b/i },
  { label: "marketing manager", pattern: /\b(?:digital|social|content|brand|growth|performance|influencer|creative)\s+marketing\s+(?:manager|lead|strategist|specialist|director|executive)\b/i },
  { label: "content creator", pattern: /\b(?:content|ugc|digital|video)\s+(?:creator|creation|generator|generation)\b/i },
  { label: "ugc strategist", pattern: /\bugc\s+(?:strategist|specialist|editor|producer)\b/i },
  { label: "photographer", pattern: /\b(?:photographer|photo\s+editor|photo\s+retoucher|retoucher|photography)\b/i },
  { label: "creative producer", pattern: /\bcreative\s+(?:producer|director|strategist)\b/i },
  { label: "creator in residence", pattern: /\bcreator\s+in\s+residence\b/i },
  { label: "video strategist", pattern: /\bvideo\s+strategist\b/i },
  { label: "motion designer", pattern: /\bmotion\s+(?:designer|graphics|artist)\b/i },
  { label: "creative technologist", pattern: /\bcreative\s+technologist\b/i },
  { label: "videographer", pattern: /\b(?:videographer|cinematographer|filmmaker|colorist)\b/i },
  { label: "animator", pattern: /\b(?:2d|3d|character)?\s*animator\b/i },
];

const AI_CREATIVE_TOOL_RULES: SignalRule[] = [
  { label: "runway", pattern: /\brunway(?:\s+gen[-\s]?[1-4]|ml)?\b/i },
  { label: "kling", pattern: /\bkling(?:\s+ai)?\b/i },
  { label: "sora", pattern: /\bsora\b/i },
  { label: "pika", pattern: /\bpika(?:\s+labs)?\b/i },
  { label: "heygen", pattern: /\bheygen\b/i },
  { label: "synthesia", pattern: /\bsynthesia\b/i },
  { label: "luma dream machine", pattern: /\b(?:luma\s+dream\s+machine|luma\s+ai|dream\s+machine)\b/i },
  { label: "midjourney", pattern: /\bmidjourney\b/i },
  { label: "comfyui", pattern: /\bcomfy\s*ui\b/i },
  { label: "stable diffusion", pattern: /\b(?:stable\s+diffusion|sdxl)\b/i },
  {
    label: "flux",
    pattern:
      /\b(?:flux(?:\.1|\s+(?:pro|dev|schnell|lora))|black\s+forest\s+labs)\b/i,
  },
  { label: "elevenlabs", pattern: /\beleven\s*labs\b/i },
  { label: "descript", pattern: /\bdescript\b/i },
  { label: "adobe firefly", pattern: /\b(?:adobe\s+)?firefly\b/i },
  { label: "capcut", pattern: /\bcapcut\b/i },
  { label: "veo", pattern: /\bveo\s*[23]?\b/i },
  { label: "krea", pattern: /\bkrea(?:\.ai)?\b/i },
  { label: "opus clip", pattern: /\bopus\s*clip\b/i },
  { label: "ai avatar", pattern: /\b(?:ai\s+avatar|ai\s+voice|ai\s+dubbing|ai\s+content|ai\s+creative|ai\s+filmmaking)\b/i },
  { label: "generative video", pattern: /\b(?:generative\s+video|text[-\s]to[-\s]video|image[-\s]to[-\s]video)\b/i },
  { label: "lora", pattern: /\blora\b/i },
];

const HARD_EXCLUDE_RULES: SignalRule[] = [
  { label: "kubernetes", pattern: /\bkubernetes\b/i },
  { label: "devops", pattern: /\b(?:devops|site\s+reliability|sre)\b/i },
  {
    label: "pure engineering role",
    pattern:
      /\b(?:backend|platform|systems|infrastructure|firmware|embedded|data|mlops|software|full[-\s]?stack|frontend|front[-\s]?end|mobile|android|ios|security|secops|solutions|forward\s+deployed|research|ml|applied\s+ai|product|electrical|mechanical|developer\s+experience|website\s+growth)\s+engineer\b/i,
  },
  {
    label: "science/hardware",
    pattern:
      /\b(?:research\s+scientist|applied\s+(?:research\s+)?scientist|data\s+scientist|hardware\s+physicist|research\s+intern)\b/i,
  },
  {
    label: "product/ui-ux design",
    pattern:
      /\b(?:product\s+designer|ui\/?ux\s+designer|ux\s+designer|design\s+systems|designer\s+advocates|industrial\s+designer)\b/i,
  },
  {
    label: "product/legal/finance/ops",
    pattern:
      /\b(?:product\s+manager|privacy\s+counsel|commercial\s+counsel|legal\s+operations|billing\s+operations|revenue\s+operations|deal\s+operations|company\s+operations|equity\s+administrator|finance\s+systems|qa\s+analyst|engineering\s+manager|talent\s+partner|technical\s+recruiter|gtm\s+systems\s+architect|taxation)\b/i,
  },
  {
    label: "sales/account/cs",
    pattern:
      /\b(?:account\s+executive|account\s+manager|account\s+management|customer\s+success|sales\s+development|sales\s+lead|partner\s+manager|partnerships\s+lead|deployment\s+strategist|adoption\s+strategist|social\s+cst|escalations|telco|business\s+development)\b/i,
  },
  { label: "medical/nursing", pattern: /\b(?:registered\s+nurse|nurse\s+practitioner|nursing|physician|pharmacist)\b/i },
  { label: "accounting", pattern: /\b(?:accountant|bookkeeper|certified\s+public\s+accountant|\bcpa\b|tax\s+manager)\b/i },
  { label: "warehouse/logistics", pattern: /\b(?:warehouse\s+(?:associate|worker|manager)|forklift|cdl\s+driver|truck\s+driver|freight\s+broker)\b/i },
];

const BLOCK_TAGS =
  "p, div, li, tr, h1, h2, h3, h4, h5, h6, section, article, blockquote, pre, header, footer";

function stripHtmlOnce(html: string): string {
  const $ = cheerio.load(html);
  $("script, style, noscript, svg, template").remove();
  $("br").replaceWith("\n");
  $("h1, h2").each((_, el) => {
    const headingText = $(el).text().replace(/\s+/g, " ").trim();
    if (headingText) {
      $(el).replaceWith(`\n\n## ${headingText}\n\n`);
    }
  });
  $("h3, h4, h5, h6").each((_, el) => {
    const headingText = $(el).text().replace(/\s+/g, " ").trim();
    if (headingText) {
      $(el).replaceWith(`\n\n### ${headingText}\n\n`);
    }
  });
  $("li").each((_, el) => {
    const itemText = $(el).text().replace(/\s+/g, " ").trim();
    if (itemText) {
      $(el).replaceWith(`\n- ${itemText}\n`);
    }
  });
  $(BLOCK_TAGS).each((_, el) => {
    $(el).prepend("\n").append("\n");
  });

  const rawText = $("body").length > 0 ? $("body").text() : $.root().text();
  return rawText
    .replace(/\u0000/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/\u00a0/g, " ")
    .split("\n")
    .map((line) => line.replace(/[ \t\f\v]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

/**
 * Strips HTML tags, scripts, and styles cleanly into readable whitespace.
 * Also handles double-encoded HTML (e.g., `&lt;p&gt;...&lt;/p&gt;`) common in ATS feeds.
 */
export function htmlToCleanText(html: string): string {
  if (!html) {
    return "";
  }

  let text = stripHtmlOnce(html.replace(/\u0000/g, ""));

  if (/&lt;/i.test(html) && /<\/?[a-z][a-z0-9]*(?:\s[^>]*)?>/i.test(text)) {
    text = stripHtmlOnce(text);
  }

  return text;
}

function collectMatches(text: string, rules: SignalRule[]): string[] {
  const matched: string[] = [];
  for (const rule of rules) {
    if (rule.pattern.test(text)) {
      matched.push(rule.label);
    }
  }
  return matched;
}

export interface PrefilterResult {
  keep: boolean;
  matchedSignals: string[];
  reason: string;
}

/**
 * Stage 1 zero-token-cost deterministic pre-filter.
 * Keeps roles matching creative production terms or AI creative tool workflows,
 * and rejects pure engineering/medical/logistics/sales roles unless paired with
 * explicit creative production role signals in the title/listing.
 */
export function prefilterListing(input: {
  title: string;
  descriptionText: string;
}): PrefilterResult {
  const title = input.title ?? "";
  const descriptionText = input.descriptionText ?? "";
  const combined = `${title}\n${descriptionText}`;

  const creativeInTitle = collectMatches(title, CREATIVE_ROLE_RULES);
  const creativeSignals = collectMatches(combined, CREATIVE_ROLE_RULES);
  const aiSignals = collectMatches(combined, AI_CREATIVE_TOOL_RULES);
  const excludeInTitle = collectMatches(title, HARD_EXCLUDE_RULES);
  const excludeSignals = collectMatches(combined, HARD_EXCLUDE_RULES);

  const matchedSignals = Array.from(new Set([...creativeSignals, ...aiSignals]));

  if (excludeInTitle.length > 0 && creativeInTitle.length === 0) {
    return {
      keep: false,
      matchedSignals,
      reason: `excluded_title_role:${excludeInTitle.join(",")}`,
    };
  }

  if (matchedSignals.length === 0) {
    return {
      keep: false,
      matchedSignals: [],
      reason:
        excludeSignals.length > 0
          ? `excluded_non_creative:${excludeSignals.join(",")}`
          : "no_creative_or_ai_signals",
    };
  }

  if (excludeSignals.length > 0 && creativeSignals.length === 0) {
    return {
      keep: false,
      matchedSignals,
      reason: `excluded_without_creative_production:${excludeSignals.join(",")}`,
    };
  }

  return {
    keep: true,
    matchedSignals,
    reason:
      creativeSignals.length > 0
        ? "matched_creative_role"
        : "matched_ai_creative_workflow",
  };
}
