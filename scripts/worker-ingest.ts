import type { IngestionTrigger } from "@/db";
import { runIngestionPipeline } from "@/lib/pipeline/runner";

function parsePositiveIntFlag(
  args: string[],
  flagName: string,
): number | undefined {
  const prefix = `${flagName}=`;
  const match = args.find((arg) => arg.startsWith(prefix));
  if (!match) return undefined;
  const parsed = Number.parseInt(match.slice(prefix.length), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function resolveTrigger(args: string[]): IngestionTrigger {
  const flag = args.find((arg) => arg.startsWith("--trigger="));
  const raw = flag?.slice("--trigger=".length).trim();
  if (raw === "github_actions" || raw === "cli" || raw === "cron_api") {
    return raw;
  }
  return process.env.GITHUB_ACTIONS === "true" ? "github_actions" : "cli";
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const trigger = resolveTrigger(args);
  const sourceLimit = parsePositiveIntFlag(args, "--source-limit");

  const summary = await runIngestionPipeline({
    trigger,
    ...(sourceLimit !== undefined ? { sourceLimit } : {}),
  });

  console.log("[worker:ingest] Ingestion complete:", JSON.stringify(summary));

  if (summary.errors.length > 0) {
    console.warn(
      `[worker:ingest] Completed with ${summary.errors.length} source/listing error(s).`,
    );
  }
}

main().catch((error: unknown) => {
  console.error("[worker:ingest] Fatal error:", error);
  process.exitCode = 1;
});
