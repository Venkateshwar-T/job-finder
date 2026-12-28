import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { IngestionTrigger } from "@/db";
import {
  runIngestionPipeline,
  type IngestionSummary,
} from "@/lib/pipeline/runner";
import { loadEnvFiles } from "./load-env";

const FATAL_AUTH_ERROR_PATTERN =
  /API_KEY_INVALID|API key not valid|UNAUTHENTICATED|PERMISSION_DENIED|(?:serpapi|jsearch)[^.\n]{0,120}(?:401|403|invalid\s+api\s+key|unauthorized|forbidden)/i;

export function getFatalIngestionFailureReason(
  summary: Pick<IngestionSummary, "preFiltered" | "llmExtracted" | "errors">,
): string | null {
  const authError = summary.errors.find((err) =>
    FATAL_AUTH_ERROR_PATTERN.test(err.message),
  );
  if (authError) {
    return `Authentication/API key failure on source ${authError.sourceId}: ${authError.message}`;
  }

  if (
    summary.preFiltered > 0 &&
    summary.llmExtracted === 0 &&
    summary.errors.length > 0
  ) {
    return `All ${summary.preFiltered} pre-filtered listing(s) failed extraction (llmExtracted=0, errors=${summary.errors.length}).`;
  }

  return null;
}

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

  const fatalReason = getFatalIngestionFailureReason(summary);
  if (fatalReason) {
    console.error(`[worker:ingest] Marking run as failed: ${fatalReason}`);
    process.exitCode = 1;
  }
}

const isDirectExecution =
  typeof process.argv[1] === "string" &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isDirectExecution) {
  loadEnvFiles();
  main().catch((error: unknown) => {
    console.error("[worker:ingest] Fatal error:", error);
    process.exitCode = 1;
  });
}
