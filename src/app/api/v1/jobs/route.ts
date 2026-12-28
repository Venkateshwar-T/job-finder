import { NextRequest } from "next/server";
import { z } from "zod";
import {
  MAX_CURSOR_OFFSET,
  MAX_PAGE_LIMIT,
  queryPublicJobs,
  type PublicJobsQueryParams,
} from "@/db/queries";
import { jsonWithCors, optionsWithCors } from "../_cors";
import { sanitizePublicJob } from "../_sanitize";

const RoleCategorySchema = z.enum([
  "ai_video_editor",
  "video_editor",
  "social_media_manager",
  "photographer",
  "content_creator",
  "other_creative",
]);

const EmploymentTypeSchema = z.enum([
  "full_time",
  "part_time",
  "contract",
  "freelance",
  "unknown",
]);

const WorkModeSchema = z.enum(["remote", "hybrid", "onsite", "unknown"]);

const ExperienceLevelSchema = z.enum([
  "entry",
  "mid",
  "senior",
  "lead",
  "unknown",
]);

const PostedWithinSchema = z.enum(["24h", "3d", "7d", "14d", "30d"]);

const RegionSchema = z.enum(["india", "usa", "uk", "japan", "global_remote"]);

const SortSchema = z.enum(["relevant", "fresh", "salary"]);

const BooleanParamSchema = z
  .enum(["true", "false"])
  .transform((value) => value === "true");

const LimitParamSchema = z
  .string()
  .trim()
  .regex(/^-?\d+$/, "limit must be an integer")
  .transform((value) => Number.parseInt(value, 10))
  .pipe(z.number().int().min(1).max(MAX_PAGE_LIMIT));

const CursorPayloadSchema = z
  .object({
    offset: z.number().int().min(0).max(MAX_CURSOR_OFFSET),
  })
  .strict();

const CursorParamSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]+$/, "cursor must be valid base64url")
  .refine((cursor) => {
    try {
      const decoded = Buffer.from(cursor, "base64url").toString("utf8");
      if (Buffer.from(decoded, "utf8").toString("base64url") !== cursor) {
        return false;
      }
      const parsed: unknown = JSON.parse(decoded);
      return CursorPayloadSchema.safeParse(parsed).success;
    } catch {
      return false;
    }
  }, "cursor is malformed");

function parseMultiEnumParam<T extends string>(
  rawValues: string[],
  schema: z.ZodType<T>,
  fieldName: string,
): { ok: true; value: T[] | undefined } | { ok: false; error: string } {
  if (rawValues.length === 0) {
    return { ok: true, value: undefined };
  }

  const tokens = rawValues
    .flatMap((entry) => entry.split(","))
    .map((token) => token.trim())
    .filter((token) => token.length > 0);

  if (tokens.length === 0) {
    return { ok: true, value: undefined };
  }

  const parsed = z.array(schema).safeParse(tokens);
  if (!parsed.success) {
    return {
      ok: false,
      error: `Invalid ${fieldName} parameter`,
    };
  }

  return { ok: true, value: parsed.data };
}

function parseJobsQuery(
  searchParams: URLSearchParams,
): { ok: true; params: PublicJobsQueryParams } | { ok: false; error: string } {
  const params: PublicJobsQueryParams = {};

  const rawQ = searchParams.get("q");
  if (rawQ !== null) {
    const trimmed = rawQ.trim();
    if (trimmed.length > 0) {
      params.q = trimmed;
    }
  }

  const multiFields = [
    ["category", RoleCategorySchema],
    ["employmentType", EmploymentTypeSchema],
    ["workMode", WorkModeSchema],
    ["experienceLevel", ExperienceLevelSchema],
  ] as const;

  for (const [field, schema] of multiFields) {
    const result = parseMultiEnumParam(searchParams.getAll(field), schema, field);
    if (!result.ok) {
      return result;
    }
    if (result.value !== undefined) {
      params[field] = result.value;
    }
  }

  const booleanFields = ["aiOnly", "hiddenAiOnly", "hasSalary"] as const;
  for (const field of booleanFields) {
    const raw = searchParams.get(field);
    if (raw !== null) {
      const parsed = BooleanParamSchema.safeParse(raw);
      if (!parsed.success) {
        return { ok: false, error: `Invalid ${field} parameter` };
      }
      params[field] = parsed.data;
    }
  }

  const rawAiTool = searchParams.get("aiTool");
  if (rawAiTool !== null) {
    const trimmed = rawAiTool.trim();
    if (trimmed.length > 0) {
      params.aiTool = trimmed;
    }
  }

  const rawRegion = searchParams.get("region");
  if (rawRegion !== null) {
    const trimmed = rawRegion.trim();
    if (trimmed.length > 0) {
      const parsed = RegionSchema.safeParse(trimmed);
      if (!parsed.success) {
        return { ok: false, error: "Invalid region parameter" };
      }
      params.region = parsed.data;
    }
  }

  const rawPostedWithin = searchParams.get("postedWithin");
  if (rawPostedWithin !== null) {
    const parsed = PostedWithinSchema.safeParse(rawPostedWithin);
    if (!parsed.success) {
      return { ok: false, error: "Invalid postedWithin parameter" };
    }
    params.postedWithin = parsed.data;
  }

  const rawSort = searchParams.get("sort");
  if (rawSort !== null) {
    const parsed = SortSchema.safeParse(rawSort);
    if (!parsed.success) {
      return { ok: false, error: "Invalid sort parameter" };
    }
    params.sort = parsed.data;
  }

  const rawLimit = searchParams.get("limit");
  if (rawLimit !== null) {
    const parsed = LimitParamSchema.safeParse(rawLimit);
    if (!parsed.success) {
      return {
        ok: false,
        error: `Invalid limit parameter: must be an integer between 1 and ${MAX_PAGE_LIMIT}`,
      };
    }
    params.limit = parsed.data;
  }

  const rawCursor = searchParams.get("cursor");
  if (rawCursor !== null) {
    const parsed = CursorParamSchema.safeParse(rawCursor);
    if (!parsed.success) {
      return { ok: false, error: "Invalid cursor parameter" };
    }
    params.cursor = parsed.data;
  }

  return { ok: true, params };
}

const JOBS_CACHE_CONTROL = "public, s-maxage=60, stale-while-revalidate=300";

export async function GET(request: NextRequest) {
  const parsed = parseJobsQuery(request.nextUrl.searchParams);
  if (!parsed.ok) {
    return jsonWithCors({ error: parsed.error }, { status: 400 });
  }

  try {
    const page = await queryPublicJobs(parsed.params);
    return jsonWithCors(
      {
        items: page.jobs.map(sanitizePublicJob),
        nextCursor: page.nextCursor,
        ...(typeof page.totalCount === "number"
          ? { totalCount: page.totalCount }
          : {}),
      },
      {
        headers: {
          "Cache-Control": JOBS_CACHE_CONTROL,
        },
      },
    );
  } catch (error) {
    console.error("[api/v1/jobs] Failed to query public jobs:", error);
    return jsonWithCors({ error: "Failed to fetch jobs" }, { status: 500 });
  }
}

export function OPTIONS() {
  return optionsWithCors();
}
