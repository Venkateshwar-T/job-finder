import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { runIngestionPipeline } from "@/lib/pipeline/runner";

function verifyBearerToken(
  authorizationHeader: string | null,
  expectedSecret: string,
): boolean {
  if (!authorizationHeader) {
    return false;
  }

  const match = authorizationHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return false;
  }

  const providedToken = match[1].trim();
  if (!providedToken) {
    return false;
  }

  const providedBuf = Buffer.from(providedToken, "utf8");
  const expectedBuf = Buffer.from(expectedSecret, "utf8");
  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }

  return timingSafeEqual(providedBuf, expectedBuf);
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret) {
    return NextResponse.json(
      { error: "CRON_SECRET is not configured" },
      { status: 500 },
    );
  }

  const authHeader = request.headers.get("authorization");
  if (!verifyBearerToken(authHeader, cronSecret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const summary = await runIngestionPipeline({
      trigger: "cron_api",
      sourceLimit: 3,
    });
    return NextResponse.json(summary, { status: 200 });
  } catch (error) {
    console.error("[api/internal/ingest-batch] Ingestion batch failed:", error);
    return NextResponse.json(
      { error: "Ingestion batch failed" },
      { status: 500 },
    );
  }
}
