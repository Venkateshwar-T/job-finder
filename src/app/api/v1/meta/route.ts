import { getPublicMeta } from "@/db/queries";
import { jsonWithCors, optionsWithCors } from "../_cors";

const META_CACHE_CONTROL = "public, s-maxage=300, stale-while-revalidate=60";

export async function GET() {
  try {
    const meta = await getPublicMeta();
    return jsonWithCors(meta, {
      headers: {
        "Cache-Control": META_CACHE_CONTROL,
      },
    });
  } catch (error) {
    console.error("[api/v1/meta] Failed to fetch public meta:", error);
    return jsonWithCors({ error: "Failed to fetch metadata" }, { status: 500 });
  }
}

export function OPTIONS() {
  return optionsWithCors();
}
