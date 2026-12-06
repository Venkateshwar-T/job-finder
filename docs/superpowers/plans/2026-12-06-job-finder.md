# Creative & AI Job Discovery Platform Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a centralized, zero-auth creative & digital job discovery web platform backed by Neon Postgres, a free-source TypeScript ingestion pipeline, Gemini structured extraction (`gemini-flash-3.5-lite`), and clean `/api/v1/*` REST endpoints.

**Architecture:** A single Next.js (App Router, TypeScript) repository houses the web UI, versioned JSON API (`/api/v1/*`), Drizzle/Neon database layer, and reusable ingestion/extraction pipeline modules (`src/lib/pipeline/`). Scheduled ingestion runs every 6 hours via a private-repo GitHub Actions workflow (`scripts/worker-ingest.ts` + `scripts/worker-check-links.ts`), with a `CRON_SECRET`-protected `/api/internal/ingest-batch` fallback.

**Tech Stack:** Next.js (App Router, TypeScript), Tailwind CSS, Neon Postgres (`@neondatabase/serverless`), Drizzle ORM (`drizzle-orm`, `drizzle-kit`), Google Gemini (`@google/genai`), `zod`, `cheerio`, `fast-xml-parser`, `vitest`, `tsx`.

**Spec:** [2026-12-06-job-finder-design.md](file:///D:/Coding%20Files/Major%20Projects/Job%20Finder/docs/superpowers/specs/2026-12-06-job-finder-design.md)

## Global Constraints

- **Target roles:** `ai_video_editor`, `video_editor`, `social_media_manager`, `photographer`, `content_creator`, `other_creative`.
- **Zero paid job APIs:** Only public ATS JSON APIs (`greenhouse`, `lever`, `ashby`), open remote/creative feeds (`remoteok`, `weworkremotely`, `remotive`, `jobicy`, `rss`), and polite `robots.txt`-compliant HTML boards (`html_board`).
- **Default Gemini model:** `gemini-flash-3.5-lite`, overridable via `GEMINI_MODEL` environment variable.
- **Zero internal source exposure:** `sourceId`, `sourcePriority`, and aggregator/scraper origins MUST NEVER appear in `/api/v1/*` responses or frontend markup.
- **Direct outbound apply:** All job links canonicalize to the original application URL with tracking parameters (`utm_*`, `ref`, `source`, `fbclid`, `gclid`, `mc_cid`, `mc_eid`, `trk`) stripped while preserving functional IDs (`gh_jid`, `id`).
- **Node & TypeScript:** Node 20+, strict TypeScript (`strict: true`), Vitest for unit/API tests.

## Review Focus

- **Malformed or relative URLs in feeds & functional query params:** Connectors or feeds returning relative paths, uppercase hosts, or `utm_source` alongside `?gh_jid=123` must canonicalize safely without throwing or stripping `gh_jid` (pinned in Task 3).
- **Semantic non-creative AI false positives:** Postings like `"AI Sales Representative selling to Video Editors"` may pass keyword pre-filtering and must be rejected cleanly by Gemini's `isRelevantCreativeRole: false` gate without entering `jobs` (pinned in Task 4 & Task 5).
- **Gemini API rate limits or malformed JSON output:** HTTP 429/503 responses or invalid schema fields from Gemini must retry with bounded backoff and skip/log the failed item without aborting the entire ingestion run (pinned in Task 5).
- **Cross-source duplicate promotion:** When a `priority_tier = 3` aggregator listing arrives first and a `priority_tier = 1` direct ATS posting arrives later with the same `fingerprint`, the existing row must promote `canonicalUrl` to the direct ATS URL and merge `aiTools` rather than creating a duplicate (pinned in Task 7).
- **API input edge cases & field stripping:** Invalid `limit`/`cursor`/`sort` query params or punctuation-heavy full-text queries (`q`) on `/api/v1/jobs` must return clean `400` validation errors or safe results without 500s, and serialized DTOs must omit `sourceId`/`sourcePriority` (pinned in Task 8).

---

### Task 1: Project Scaffolding, Git Init & Test Tooling

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.ts`, `vitest.config.ts`, `.env.example`, `.gitignore`, `src/app/layout.tsx`, `src/app/globals.css`, `src/app/page.tsx`

**Interfaces:**
- Produces: Working Next.js App Router + Tailwind + Vitest workspace with npm scripts `dev`, `build`, `test`, `typecheck`, `db:generate`, `db:migrate`, `worker:ingest`, `worker:check-links`, `sources:seed`.

- [ ] **Step 1: Initialize git repository and Next.js TypeScript workspace**

Initialize `.git`, create `package.json` with Next.js (`next`, `react`, `react-dom`), Drizzle (`drizzle-orm`, `@neondatabase/serverless`, `drizzle-kit`), pipeline dependencies (`@google/genai`, `zod`, `cheerio`, `fast-xml-parser`, `lucide-react`), and dev dependencies (`typescript`, `@types/node`, `@types/react`, `@types/react-dom`, `tailwindcss`, `@tailwindcss/postcss`, `vitest`, `@vitejs/plugin-react`, `tsx`), and install packages.

- [ ] **Step 2: Configure TypeScript, Next.js, Vitest, Tailwind, and `.env.example`**

Create `tsconfig.json` (`strict: true`, `@/*` -> `./src/*`), `next.config.ts`, `vitest.config.ts` (path alias `@` resolved, Node environment default), `.gitignore` (excluding `.env*`, `node_modules`, `.next`), and `.env.example` documenting `DATABASE_URL`, `GEMINI_API_KEY`, `GEMINI_MODEL=gemini-flash-3.5-lite`, and `CRON_SECRET`.

- [ ] **Step 3: Write a smoke test in `src/lib/__tests__/smoke.test.ts` and placeholder `src/app/page.tsx`**

```ts
import { describe, expect, it } from "vitest";

describe("workspace setup", () => {
  it("resolves environment defaults cleanly", () => {
    expect(process.env.GEMINI_MODEL ?? "gemini-flash-3.5-lite").toBeTruthy();
  });
});
```

- [ ] **Step 4: Run test & typecheck to verify toolchain**

Run: `npx vitest run src/lib/__tests__/smoke.test.ts` and `npm run typecheck`
Expected: PASS (1 passed), 0 TypeScript errors.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "chore: scaffold Next.js, Drizzle, Gemini, and Vitest workspace"
```

---

### Task 2: Neon Postgres Schema, Migrations & Public Query Projections

**Files:**
- Create: `src/db/schema.ts`, `src/db/index.ts`, `src/db/queries.ts`, `drizzle.config.ts`, `src/db/migrations/0000_init.sql`
- Test: `src/db/__tests__/queries.test.ts`

**Interfaces:**
- Consumes: `@neondatabase/serverless`, `drizzle-orm`
- Produces:
  - `sources`, `jobs`, `ingestionRuns` Drizzle table definitions (`src/db/schema.ts`)
  - `getDb()` returning typed Drizzle client (`src/db/index.ts`)
  - `toPublicJobSummary(row): PublicJobSummary`, `toPublicJobDetail(row): PublicJobDetail`, `queryPublicJobs(params)`, `getPublicJobById(id)`, `getPublicMeta()` (`src/db/queries.ts`)

- [ ] **Step 1: Write the failing test for public DTO projection and field stripping**

In `src/db/__tests__/queries.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { toPublicJobSummary, toPublicJobDetail } from "../queries";

describe("public job projections", () => {
  it("strips internal sourceId, sourcePriority, fingerprint, and contentHash", () => {
    const row = {
      id: "11111111-1111-1111-1111-111111111111",
      canonicalUrl: "https://boards.greenhouse.io/studio/jobs/42",
      fingerprint: "secret-fp",
      contentHash: "secret-hash",
      sourceId: "22222222-2222-2222-2222-222222222222",
      sourcePriority: 1,
      title: "Senior Video Editor",
      companyName: "Studio X",
      companyWebsite: "https://studiox.ai",
      companyLogoUrl: null,
      locationRaw: "Remote - Global",
      workMode: "remote",
      regionTags: ["global"],
      employmentType: "full_time",
      roleCategory: "video_editor",
      aiTools: ["Runway", "Kling"],
      aiMentionSource: "description_only",
      experienceLevel: "senior",
      salaryMin: 90000,
      salaryMax: 120000,
      salaryCurrency: "USD",
      salaryPeriod: "year",
      requirements: ["3+ years Premiere", "Experience with Runway Gen-3"],
      summary: "Edit short-form AI-assisted video.",
      descriptionText: "Full body text",
      relevanceScore: 92,
      freshnessScore: 100,
      rankScore: 96.4,
      postedAt: new Date("2026-12-06T12:00:00Z"),
      firstSeenAt: new Date("2026-12-06T12:05:00Z"),
      lastSeenAt: new Date("2026-12-06T12:05:00Z"),
      lastVerifiedAt: null,
      isActive: true,
    };

    const summary = toPublicJobSummary(row);
    expect(summary).not.toHaveProperty("sourceId");
    expect(summary).not.toHaveProperty("sourcePriority");
    expect(summary).not.toHaveProperty("fingerprint");
    expect(summary).not.toHaveProperty("contentHash");
    expect(summary).not.toHaveProperty("descriptionText");
    expect(summary.applyUrl).toBe(row.canonicalUrl);
    expect(summary.salary).toEqual({ min: 90000, max: 120000, currency: "USD", period: "year" });

    const detail = toPublicJobDetail(row);
    expect(detail.descriptionText).toBe("Full body text");
    expect(detail).not.toHaveProperty("sourceId");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/db/__tests__/queries.test.ts`
Expected: FAIL because `../queries` does not exist.

- [ ] **Step 3: Implement `src/db/schema.ts`, `src/db/index.ts`, `drizzle.config.ts`, and migration SQL**

Define `sources`, `jobs`, and `ingestionRuns` matching Section 3 of the spec exactly (including `canonicalUrl` unique index, `(fingerprint, isActive)` index, partial active indexes, GIN index on `aiTools`, and generated `tsvector` `search_vector` column + GIN index in `0000_init.sql`). `getDb()` lazily constructs the Neon HTTP/serverless Drizzle instance using `process.env.DATABASE_URL`.

- [ ] **Step 4: Implement `src/db/queries.ts`**

Implement `toPublicJobSummary`, `toPublicJobDetail`, `queryPublicJobs` (supporting `q` via `websearch_to_tsquery`, category/workMode/employmentType/experienceLevel/aiOnly/hiddenAiOnly/aiTool/hasSalary/postedWithin filters, `sort` = `relevant` | `fresh` | `salary`, and cursor pagination), `getPublicJobById`, and `getPublicMeta`. Never select or serialize `sourceId`, `sourcePriority`, `fingerprint`, or `contentHash`.

- [ ] **Step 5: Run tests to verify pass**

Run: `npx vitest run src/db/__tests__/queries.test.ts` and `npm run typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/db drizzle.config.ts
git commit -m "feat: add Neon Drizzle schema, migrations, and public job queries"
```

---

### Task 3: Pipeline Types, URL Canonicalizer, Fingerprinter & Ranker

**Files:**
- Create: `src/lib/pipeline/types.ts`, `src/lib/pipeline/canonicalize.ts`, `src/lib/pipeline/ranker.ts`
- Test: `src/lib/pipeline/__tests__/canonicalize.test.ts`, `src/lib/pipeline/__tests__/ranker.test.ts`

**Interfaces:**
- Produces:
  - Types: `ConnectorType`, `RoleCategory`, `WorkMode`, `EmploymentType`, `ExperienceLevel`, `AiMentionSource`, `RawJobListing`, `ExtractedJobData`, `SourceRecord`, `SourceConnector` (`src/lib/pipeline/types.ts`)
  - `canonicalizeUrl(rawUrl: string, baseUrl?: string): string | null`
  - `computeFingerprint(companyName: string, title: string, workMode: WorkMode): string`
  - `computeContentHash(title: string, descriptionText: string): string`
  - `computeFreshnessScore(referenceDate: Date, now?: Date): number`
  - `computeRankScore(input: { relevanceScore: number; freshnessScore: number; aiMentionSource: AiMentionSource; roleCategory: RoleCategory; aiToolsCount: number; hasSalary: boolean }): number`

- [ ] **Step 1: Write failing tests in `canonicalize.test.ts` and `ranker.test.ts`**

In `canonicalize.test.ts`, assert:
1. Strips `utm_source`, `utm_medium`, `ref`, `source`, `fbclid`, `gclid`, `trk`, `mc_cid`, `mc_eid` while preserving `?gh_jid=98765` and `?id=42` and lowercasing hostname + trimming trailing slash.
2. Resolves relative URLs when `baseUrl` is passed, and returns `null` for invalid/non-http(s) URLs (`javascript:void(0)`, empty string) without throwing. (Review Focus #1)
3. `computeFingerprint("Studio Alpha, Inc.", "Video Editor (Remote)", "remote")` equals `computeFingerprint("Studio Alpha", "Video Editor [Urgent]", "remote")`.

In `ranker.test.ts`, assert:
1. `computeFreshnessScore` matches exact spec buckets (`<=24h`: 100, `1-3d`: 85, `3-7d`: 65, `7-14d`: 40, `14-30d`: 20, `>30d`: 5).
2. `computeRankScore` applies `relevanceScore * 0.45 + freshnessScore * 0.40 + aiSignalBoost * 0.15 + (hasSalary ? 5 : 0)` with `aiSignalBoost` = 100 for `description_only`/`ai_video_editor`, 90 for `title`, 80 for `aiToolsCount > 0`, 25 for `none`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/pipeline/__tests__/canonicalize.test.ts src/lib/pipeline/__tests__/ranker.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `types.ts`, `canonicalize.ts`, and `ranker.ts`**

Implement the exact signatures, SHA-256 hashing (`node:crypto`), URL param filtering, company/title normalization, and deterministic scoring formulas.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/lib/pipeline/__tests__/canonicalize.test.ts src/lib/pipeline/__tests__/ranker.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/pipeline/types.ts src/lib/pipeline/canonicalize.ts src/lib/pipeline/ranker.ts src/lib/pipeline/__tests__/
git commit -m "feat: add pipeline types, URL canonicalizer, fingerprinter, and ranker"
```

---

### Task 4: Deterministic Pre-Filter & Source Connectors

**Files:**
- Create: `src/lib/pipeline/prefilter.ts`, `src/lib/pipeline/http.ts`, `src/lib/pipeline/connectors/greenhouse.ts`, `src/lib/pipeline/connectors/lever.ts`, `src/lib/pipeline/connectors/ashby.ts`, `src/lib/pipeline/connectors/remoteok.ts`, `src/lib/pipeline/connectors/weworkremotely.ts`, `src/lib/pipeline/connectors/remotive.ts`, `src/lib/pipeline/connectors/jobicy.ts`, `src/lib/pipeline/connectors/rss.ts`, `src/lib/pipeline/connectors/html-board.ts`, `src/lib/pipeline/connectors/index.ts`
- Test: `src/lib/pipeline/__tests__/prefilter.test.ts`, `src/lib/pipeline/__tests__/connectors.test.ts`

**Interfaces:**
- Consumes: `RawJobListing`, `SourceConnector`, `SourceRecord`, `ConnectorType` (`src/lib/pipeline/types.ts`)
- Produces:
  - `htmlToCleanText(html: string): string` and `prefilterListing(input: { title: string; descriptionText: string }): { keep: boolean; matchedSignals: string[]; reason: string }` (`prefilter.ts`)
  - `getConnector(type: ConnectorType): SourceConnector` (`connectors/index.ts`)
  - `fetchWithTimeout(url: string, options?: RequestInit & { timeoutMs?: number }): Promise<Response>` (`http.ts`)

- [ ] **Step 1: Write failing tests in `prefilter.test.ts` and `connectors.test.ts`**

In `prefilter.test.ts`, assert:
1. Keeps `"Video Editor"` whose description mentions `"Runway Gen-3 and Kling workflows"` (`keep: true`).
2. Keeps `"Social Media Manager"` or `"Photographer"` or `"Content Creator"` without AI keywords (`keep: true`).
3. Rejects `"Senior Kubernetes Platform Engineer"` and `"Enterprise Account Executive"` (`keep: false`).
4. Keeps `"Creative Technologist"` mentioning `"ComfyUI"` and `"ElevenLabs"` even without `"video editor"` in title (`keep: true`).

In `connectors.test.ts`, test parser output (`RawJobListing[]`) using mocked `fetch` fixtures for Greenhouse, Lever, Ashby, RemoteOK (including skipping RemoteOK's metadata element at index 0), We Work Remotely RSS, Remotive, Jobicy, generic RSS/Atom, and `html_board` selector config.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/pipeline/__tests__/prefilter.test.ts src/lib/pipeline/__tests__/connectors.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `http.ts`, `prefilter.ts`, and all 9 connectors + `connectors/index.ts`**

- `http.ts`: 15s default timeout (`AbortSignal.timeout`), descriptive `User-Agent`, optional per-host polite delay.
- `prefilter.ts`: uses `cheerio` to strip tags/scripts/styles cleanly into readable whitespace, checks creative role regexes & AI creative tool dictionary, excludes pure engineering/medical/logistics/sales unless paired with explicit creative production keywords.
- Connectors: parse each feed's schema cleanly, stripping HTML to `descriptionText`, preserving `postedAt`, `locationRaw`, `companyName`, `applyUrl`, and optional salary/logo hints.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/lib/pipeline/__tests__/prefilter.test.ts src/lib/pipeline/__tests__/connectors.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/pipeline/http.ts src/lib/pipeline/prefilter.ts src/lib/pipeline/connectors src/lib/pipeline/__tests__/
git commit -m "feat: add deterministic creative/AI pre-filter and 9 free source connectors"
```

---

### Task 5: Gemini Structured Extractor (`gemini-flash-3.5-lite`)

**Files:**
- Create: `src/lib/pipeline/extractor.ts`
- Test: `src/lib/pipeline/__tests__/extractor.test.ts`

**Interfaces:**
- Consumes: `RawJobListing`, `ExtractedJobData` (`src/lib/pipeline/types.ts`), `@google/genai`, `zod`
- Produces:
  - `ExtractedJobSchema` (Zod schema)
  - `extractJobWithGemini(listing: RawJobListing, deps?: { client?: GeminiGenerateFn; maxRetries?: number }): Promise<ExtractedJobData>`
  - `getGeminiModelName(): string` (returns `process.env.GEMINI_MODEL || "gemini-flash-3.5-lite"`)

- [ ] **Step 1: Write failing tests in `extractor.test.ts`**

Test with injected mock `client`:
1. Parses valid structured JSON for a generic `"Video Editor"` title with `"Runway"` and `"HeyGen"` in the body -> `aiMentionSource: "description_only"`, `aiTools: ["Runway", "HeyGen"]`, `isRelevantCreativeRole: true`.
2. Accepts `isRelevantCreativeRole: false` for `"AI Sales Representative selling to video editors"` (Review Focus #2).
3. Retries on transient 429/503 error and succeeds on attempt 2; throws descriptive error after max retries or malformed non-JSON response without crashing caller (Review Focus #3).
4. Truncates descriptions over 8,000 characters cleanly before calling Gemini.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/pipeline/__tests__/extractor.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/lib/pipeline/extractor.ts`**

Configure `@google/genai` with `responseMimeType: "application/json"` and `responseSchema`, validate with `ExtractedJobSchema` (`zod`), normalize AI tool capitalization, clamp `relevanceScore` to `0–100`, and implement exponential backoff (e.g., 500ms, 1500ms) on rate-limit/transient failures.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/pipeline/__tests__/extractor.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/pipeline/extractor.ts src/lib/pipeline/__tests__/extractor.test.ts
git commit -m "feat: add Gemini structured extractor with Zod validation and retry backoff"
```

---

### Task 6: Link Health Verifier

**Files:**
- Create: `src/lib/pipeline/link-checker.ts`
- Test: `src/lib/pipeline/__tests__/link-checker.test.ts`

**Interfaces:**
- Consumes: `fetchWithTimeout` (`src/lib/pipeline/http.ts`)
- Produces:
  - `checkJobUrlStatus(url: string, fetchFn?: typeof fetch): Promise<{ active: boolean; reason?: string }>`
  - `runLinkVerification(options?: { batchLimit?: number; staleHours?: number }): Promise<{ checked: number; deactivated: number }>`

- [ ] **Step 1: Write failing tests in `link-checker.test.ts`**

Test `checkJobUrlStatus` with mocked `fetchFn`:
1. HTTP `200` on `HEAD` -> `{ active: true }`.
2. HTTP `404` or `410` -> `{ active: false, reason: "http_404" }`.
3. HTTP `405` on `HEAD` falls back to `GET`; if HTML contains `"no longer accepting applications"` -> `{ active: false, reason: "closed_marker" }`.
4. Redirect from `https://company.com/jobs/123` to `https://company.com/careers` (generic root with no job slug/ID) -> `{ active: false, reason: "generic_careers_redirect" }`.
5. Network timeout/5xx keeps job active (`{ active: true, reason: "transient_error" }`) so temporary downtime doesn't falsely delete jobs.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/pipeline/__tests__/link-checker.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/lib/pipeline/link-checker.ts`**

Implement `checkJobUrlStatus` and `runLinkVerification` (queries active jobs where `lastVerifiedAt` is null or `< now() - 24h`, updates `lastVerifiedAt` / `isActive = false`, and expires unrefreshed jobs where `firstSeenAt < now() - 35 days` and `lastSeenAt < now() - 7 days`).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/pipeline/__tests__/link-checker.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/pipeline/link-checker.ts src/lib/pipeline/__tests__/link-checker.test.ts
git commit -m "feat: add active link verifier and stale listing expiry"
```

---

### Task 7: Ingestion Runner, Seed Registry, CLI Scripts, Batch Endpoint & GitHub Actions

**Files:**
- Create: `src/lib/pipeline/runner.ts`, `src/lib/pipeline/seed-sources.json`, `scripts/worker-ingest.ts`, `scripts/worker-check-links.ts`, `scripts/sources-seed.ts`, `src/app/api/internal/ingest-batch/route.ts`, `.github/workflows/ingest.yml`
- Test: `src/lib/pipeline/__tests__/runner.test.ts`

**Interfaces:**
- Consumes: `getConnector`, `prefilterListing`, `canonicalizeUrl`, `computeFingerprint`, `computeContentHash`, `extractJobWithGemini`, `computeFreshnessScore`, `computeRankScore`, `src/db/*`
- Produces:
  - `upsertExtractedJob(params): Promise<"inserted" | "updated" | "deduped">`
  - `runIngestionPipeline(options: { trigger: "github_actions" | "cli" | "cron_api"; sourceLimit?: number }): Promise<IngestionSummary>`

- [ ] **Step 1: Write failing tests in `runner.test.ts`**

Test with an in-memory/mocked DB adapter:
1. **Hash short-circuit:** Existing job with identical `contentHash` skips `extractJobWithGemini` and updates `lastSeenAt`.
2. **Cross-source dedupe & tier promotion (Review Focus #4):** Existing `priority_tier = 3` job (`https://remoteok.com/l/99`) matched by `fingerprint` against incoming `priority_tier = 1` Greenhouse job (`https://boards.greenhouse.io/acme/jobs/123`) promotes `canonicalUrl` to Greenhouse, sets `sourcePriority = 1`, and merges `aiTools` union without inserting a second row.
3. **Circuit breaker:** A source failing 10 consecutive times flips `isActive = false`; single-source errors are recorded in `ingestion_runs.errors` without aborting remaining sources.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/pipeline/__tests__/runner.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `runner.ts`, `seed-sources.json`, CLI scripts, `/api/internal/ingest-batch/route.ts`, and `.github/workflows/ingest.yml`**

- `runner.ts`: bounded concurrency (4 Gemini calls in parallel), refreshes `freshnessScore` and `rankScore` on active jobs, logs `ingestion_runs` row.
- `seed-sources.json`: curated initial list of verified public RemoteOK/WWR/Remotive/Jobicy feeds and sample creative/AI company Greenhouse/Lever/Ashby boards (idempotent upsert by `name` in `sources-seed.ts`).
- `POST /api/internal/ingest-batch/route.ts`: validates `Authorization: Bearer ${process.env.CRON_SECRET}` (`401` if invalid), runs `runIngestionPipeline({ trigger: "cron_api", sourceLimit: 3 })`.
- `.github/workflows/ingest.yml`: `schedule: [{ cron: "0 */6 * * *" }]` + `workflow_dispatch`, Node 20, `npm ci`, runs `npx tsx scripts/worker-ingest.ts` and `npx tsx scripts/worker-check-links.ts` using `DATABASE_URL`, `GEMINI_API_KEY`, `GEMINI_MODEL` secrets.

- [ ] **Step 4: Run tests and verify pass**

Run: `npx vitest run src/lib/pipeline/__tests__/runner.test.ts` and `npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/pipeline/runner.ts src/lib/pipeline/seed-sources.json scripts src/app/api/internal .github src/lib/pipeline/__tests__/runner.test.ts
git commit -m "feat: add ingestion runner, source seeding, CLI workers, and 6h GitHub workflow"
```

---

### Task 8: Public REST API Endpoints (`/api/v1/*`)

**Files:**
- Create: `src/app/api/v1/_cors.ts`, `src/app/api/v1/jobs/route.ts`, `src/app/api/v1/jobs/[id]/route.ts`, `src/app/api/v1/meta/route.ts`, `src/app/api/v1/health/route.ts`
- Test: `src/app/api/v1/__tests__/routes.test.ts`

**Interfaces:**
- Consumes: `queryPublicJobs`, `getPublicJobById`, `getPublicMeta`, `getDb` (`src/db/*`)
- Produces: Versioned JSON REST endpoints with CORS headers (`Access-Control-Allow-Origin: *` for public read endpoints) and Zod query validation.

- [ ] **Step 1: Write failing tests in `routes.test.ts`**

Test route handlers with mocked DB query layer:
1. `GET /api/v1/jobs?category=video_editor&hiddenAiOnly=true&sort=fresh&limit=10` forwards normalized filters and returns `{ items, nextCursor }` with zero `sourceId`/`sourcePriority` keys in serialized JSON (Review Focus #5).
2. `GET /api/v1/jobs?limit=999` or `?sort=invalid` returns HTTP `400` JSON error instead of crashing (Review Focus #5).
3. `GET /api/v1/jobs/[id]` returns `404` when missing/inactive and `200` with `descriptionText` + `applyUrl` when active.
4. `GET /api/v1/meta` and `GET /api/v1/health` return expected JSON shapes and CORS headers.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/app/api/v1/__tests__/routes.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `_cors.ts` and all four `/api/v1/*` route handlers**

Validate query parameters with `zod`, attach CORS + `OPTIONS` handlers, set `Cache-Control: public, s-maxage=300` on `/api/v1/meta`, and sanitize malformed UUIDs on `/api/v1/jobs/[id]` (`400`/`404`).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/app/api/v1/__tests__/routes.test.ts` and `npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/v1
git commit -m "feat: add public versioned /api/v1 REST endpoints with CORS and validation"
```

---

### Task 9: Branded Editorial Job Discovery Web UI

**Files:**
- Create: `src/components/JobBoardClient.tsx`, `src/components/JobCard.tsx`, `src/components/JobDetailDrawer.tsx`, `src/components/FilterBar.tsx`, `src/app/jobs/[id]/page.tsx`
- Modify: `src/app/layout.tsx`, `src/app/globals.css`, `src/app/page.tsx`
- Test: `src/components/__tests__/JobCard.test.tsx`

**Interfaces:**
- Consumes: `PublicJobSummary`, `PublicJobDetail`, `PublicMeta` (`src/db/queries.ts`), `/api/v1/jobs`, `/api/v1/jobs/[id]`
- Produces: Responsive public web discovery interface with instant search, role category tabs, hidden-AI-in-description badge & toggle, filter controls, slide-over job drawer, `/jobs/[id]` shareable page, and clean **Apply on Company Site ↗** outbound CTA.

- [ ] **Step 1: Write failing unit/component test in `src/components/__tests__/JobCard.test.tsx`**

Verify that `JobCard` formatting/helper logic renders `"AI in Description"` indicator when `aiMentionSource === "description_only"`, displays up to 4 AI tool chips + overflow count, formats salary ranges cleanly, and never renders any aggregator/source attribution string.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/__tests__/JobCard.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement editorial typography/theme (`layout.tsx`, `globals.css`) and discovery components (`JobCard`, `FilterBar`, `JobDetailDrawer`, `JobBoardClient`, `page.tsx`, `jobs/[id]/page.tsx`)**

- Clean editorial layout (warm neutral/high-contrast surface, crisp sans + monospace metadata accents, clear visual hierarchy, mobile-responsive).
- Server-render initial page & metadata cleanly (gracefully showing empty-state guidance if `DATABASE_URL` isn't configured yet during static/local preview), hydrating `JobBoardClient` for instant search/filter updates via `/api/v1/jobs`.
- Prominent `Apply on Company Site ↗` anchor (`target="_blank" rel="noopener noreferrer"`).

- [ ] **Step 4: Run full test suite, typecheck, and production build**

Run: `npm test`, `npm run typecheck`, and `npm run build`
Expected: All tests PASS, 0 TypeScript errors, Next.js production build succeeds.

- [ ] **Step 5: Commit**

```bash
git add src/app src/components
git commit -m "feat: add branded creative and AI job discovery web UI"
```
