import { runLinkVerification } from "@/lib/pipeline/link-checker";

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

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const batchLimit = parsePositiveIntFlag(args, "--batch-limit");
  const staleHours = parsePositiveIntFlag(args, "--stale-hours");

  const summary = await runLinkVerification({
    ...(batchLimit !== undefined ? { batchLimit } : {}),
    ...(staleHours !== undefined ? { staleHours } : {}),
  });

  console.log(
    "[worker:check-links] Link verification complete:",
    JSON.stringify(summary),
  );
}

main().catch((error: unknown) => {
  console.error("[worker:check-links] Fatal error:", error);
  process.exitCode = 1;
});
