import { NextRequest } from "next/server";
import { z } from "zod";
import { getPublicJobById } from "@/db/queries";
import { jsonWithCors, optionsWithCors } from "../../_cors";
import { sanitizePublicJob } from "../../_sanitize";

const UuidParamSchema = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

const JOB_DETAIL_CACHE_CONTROL =
  "public, s-maxage=120, stale-while-revalidate=600";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const parsedId = UuidParamSchema.safeParse(id);
  if (!parsedId.success) {
    return jsonWithCors({ error: "Invalid job id" }, { status: 400 });
  }

  try {
    const job = await getPublicJobById(parsedId.data);
    if (!job) {
      return jsonWithCors({ error: "Job not found" }, { status: 404 });
    }

    return jsonWithCors(sanitizePublicJob(job), {
      headers: {
        "Cache-Control": JOB_DETAIL_CACHE_CONTROL,
      },
    });
  } catch (error) {
    console.error("[api/v1/jobs/[id]] Failed to fetch job detail:", error);
    return jsonWithCors({ error: "Failed to fetch job" }, { status: 500 });
  }
}

export function OPTIONS() {
  return optionsWithCors();
}
