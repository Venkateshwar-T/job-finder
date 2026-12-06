import { desc, isNotNull, sql } from "drizzle-orm";
import { getDb, ingestionRuns } from "@/db";
import { jsonWithCors, optionsWithCors } from "../_cors";

export async function GET() {
  try {
    const db = getDb();
    await db.execute(sql`select 1`);

    const latestRuns = await db
      .select({
        finishedAt: ingestionRuns.finishedAt,
      })
      .from(ingestionRuns)
      .where(isNotNull(ingestionRuns.finishedAt))
      .orderBy(desc(ingestionRuns.finishedAt))
      .limit(1);

    const finishedAt = latestRuns[0]?.finishedAt ?? null;

    return jsonWithCors(
      {
        status: "ok",
        lastIngestionAt: finishedAt ? finishedAt.toISOString() : null,
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    console.error("[api/v1/health] Health check failed:", error);
    return jsonWithCors(
      {
        status: "error",
        lastIngestionAt: null,
      },
      {
        status: 503,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  }
}

export function OPTIONS() {
  return optionsWithCors();
}
