import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, sources, type ConnectorType, type Database } from "@/db";
import { loadEnvFiles } from "./load-env";

const SeedSourceSchema = z.object({
  name: z.string().min(1),
  connectorType: z.enum([
    "greenhouse",
    "lever",
    "ashby",
    "remoteok",
    "weworkremotely",
    "remotive",
    "jobicy",
    "himalayas",
    "rss",
    "html_board",
    "serpapi",
    "jsearch",
  ]),
  priorityTier: z.number().int().min(1).max(3),
  config: z.record(z.string(), z.unknown()),
  isActive: z.boolean().optional().default(true),
});

const SeedSourcesArraySchema = z.array(SeedSourceSchema);

export type SeedSourceEntry = z.infer<typeof SeedSourceSchema>;

export interface SeedSourcesSummary {
  total: number;
  inserted: number;
  updated: number;
}

const DEFAULT_SEED_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../src/lib/pipeline/seed-sources.json",
);

export async function loadSeedSources(
  filePath: string = DEFAULT_SEED_PATH,
): Promise<SeedSourceEntry[]> {
  const raw = await readFile(filePath, "utf8");
  const parsed = JSON.parse(raw) as unknown;
  return SeedSourcesArraySchema.parse(parsed);
}

/**
 * Idempotently upserts curated job sources from `seed-sources.json` by `name`.
 * Existing rows update their connectorType, priorityTier, and config without
 * resetting runtime circuit-breaker state (`isActive` / `consecutiveFailures`).
 */
export async function seedSources(
  db: Database = getDb(),
  entries?: SeedSourceEntry[],
): Promise<SeedSourcesSummary> {
  const items = entries ?? (await loadSeedSources());
  let inserted = 0;
  let updated = 0;

  for (const entry of items) {
    const existing = await db
      .select({ id: sources.id, config: sources.config })
      .from(sources)
      .where(eq(sources.name, entry.name))
      .limit(1);

    if (existing[0]) {
      const prevConfig =
        existing[0].config && typeof existing[0].config === "object"
          ? existing[0].config
          : {};
      const mergedConfig: Record<string, unknown> = { ...entry.config };
      if (typeof prevConfig.quotaMonth === "string") {
        mergedConfig.quotaMonth = prevConfig.quotaMonth;
      }
      if (typeof prevConfig.quotaUsed === "number") {
        mergedConfig.quotaUsed = prevConfig.quotaUsed;
      }

      await db
        .update(sources)
        .set({
          connectorType: entry.connectorType as ConnectorType,
          priorityTier: entry.priorityTier,
          config: mergedConfig,
        })
        .where(eq(sources.id, existing[0].id));
      updated += 1;
    } else {
      await db.insert(sources).values({
        name: entry.name,
        connectorType: entry.connectorType as ConnectorType,
        priorityTier: entry.priorityTier,
        config: entry.config,
        isActive: entry.isActive,
      });
      inserted += 1;
    }
  }

  return {
    total: items.length,
    inserted,
    updated,
  };
}

async function main(): Promise<void> {
  const summary = await seedSources();
  console.log(
    `[sources:seed] Processed ${summary.total} sources (inserted: ${summary.inserted}, updated: ${summary.updated}).`,
  );
}

const isDirectExecution =
  typeof process.argv[1] === "string" &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isDirectExecution) {
  loadEnvFiles();
  main().catch((error: unknown) => {
    console.error("[sources:seed] Failed:", error);
    process.exitCode = 1;
  });
}
