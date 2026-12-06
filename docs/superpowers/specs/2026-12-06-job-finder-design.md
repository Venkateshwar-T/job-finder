# Creative & AI Job Discovery Platform — Design Specification

**Date:** 2026-12-06
**Status:** Draft for Review

## 1. Overview & Product Goals

A centralized job discovery web platform that automatically collects, enriches, deduplicates, and ranks creative and digital job listings from multiple free sources—with a special focus on surfacing roles where AI workflows/tools are buried in the description rather than stated in the title.

### Target Roles
- **AI Video Editors** (`ai_video_editor`)
- **Video Editors** (`video_editor`)
- **Social Media Managers** (`social_media_manager`)
- **Photographers** (`photographer`)
- **Content Creators** (`content_creator`)
- **Other Creative / AI Production** (`other_creative`) — adjacent roles (e.g., Motion Designer, Creative Producer, UGC Strategist) that pass creative + AI production relevance checks.

### Core Requirements
1. **Multi-source aggregation (zero paid job-board APIs):** Collect from public ATS JSON APIs, open remote/creative RSS & JSON feeds, and scrape-friendly creative boards.
2. **Description-level AI discovery:** Detect AI video/image/audio tools (e.g., Runway, Kling, Sora, Pika, HeyGen, ComfyUI, Midjourney, ElevenLabs, Descript, CapCut, Firefly) even when the job title is generic (e.g., "Video Editor" or "Content Creator").
3. **Structured metadata extraction:** Extract company details, salary range/currency/period, location & work mode, employment type, experience level, key requirements, summary, and clean application links.
4. **Deduplication & freshness prioritization:** Merge duplicate postings across platforms (preferring direct ATS application URLs), rank by relevance + freshness + AI signal, and deactivate dead links.
5. **Clean branded presentation:** Open public listing site (no user accounts, logins, or team tracking). Hides internal aggregator/scraper origins from visitors and links directly to the original application page with tracking parameters stripped.
6. **Future Desktop/Mobile readiness:** All data flows through clean, versioned `/api/v1/*` JSON endpoints decoupled from the Next.js UI.

### Explicit Non-Goals (v1)
- No user accounts, saved-job auth, team triage, or in-app resume submission.
- No paid job-aggregator APIs (SerpApi, JSearch) or brittle anti-bot scraping of LinkedIn/Indeed.

---

## 2. Tech Stack & Deployment Architecture

| Layer | Choice | Rationale |
|---|---|---|
| **Web & API** | Next.js (App Router, TypeScript) | Unified TypeScript codebase serving both the web UI and `/api/v1/*` REST endpoints for future mobile/desktop apps. |
| **Database** | Neon Postgres + Drizzle ORM (`@neondatabase/serverless`) | Serverless Postgres with 1 GB free storage, automatic scale-to-zero/wake (no 7-day pause), branching, and native `tsvector` full-text search. |
| **LLM Extractor** | Google Gemini (`gemini-flash-3.5-lite`, overridable via `GEMINI_MODEL`) | Fast, low-cost structured JSON extraction via `@google/genai` (or Google Generative AI SDK) with Zod schema validation. |
| **Scheduled Ingestion** | GitHub Actions (`0 */6 * * *`) on private repo | ~240 min/month out of 2,000 free Linux min/month; zero serverless timeout risk; manual `workflow_dispatch` supported. |
| **Fallback / CLI** | `scripts/worker-*.ts` + `POST /api/internal/ingest-batch` | Shared pipeline modules runnable locally via CLI or via `cron-job.org` (batch-capped <30s, `CRON_SECRET`-protected) if ever moving off Actions. |

### Module Layout

```text
src/
  app/
    page.tsx                          # Public job discovery board
    jobs/[id]/page.tsx                # Shareable permalink job detail view
    api/
      v1/
        jobs/route.ts                 # GET paginated/filtered/searched jobs
        jobs/[id]/route.ts            # GET single job detail
        meta/route.ts                 # GET category counts, top AI tools, filter facets
        health/route.ts               # GET service + DB health check
      internal/
        ingest-batch/route.ts         # POST CRON_SECRET-protected batch fallback
  db/
    index.ts                          # Neon + Drizzle client
    schema.ts                         # sources, jobs, ingestion_runs tables
    queries.ts                        # Public read queries (excludes internal source metadata)
    migrations/
  lib/
    pipeline/
      types.ts                        # RawJobListing, ExtractedJobData, SourceConnector
      connectors/                     # greenhouse, lever, ashby, remoteok, wwr, remotive, jobicy, rss, html
      prefilter.ts                    # Deterministic creative + AI keyword gate
      canonicalize.ts                 # URL tracking-param stripping + company/title fingerprint
      extractor.ts                    # Gemini structured extractor + Zod schema
      ranker.ts                       # Relevance, freshness decay, AI-signal scoring
      link-checker.ts                 # HTTP / ATS closed-job verification
      runner.ts                       # Orchestrates fetch -> filter -> extract -> upsert -> stats
scripts/
  worker-ingest.ts                    # CLI entrypoint for GitHub Actions & local runs
  worker-check-links.ts               # CLI entrypoint for expired link verification
  sources-seed.ts                     # Seeds/updates sources table from local JSON/env config
.github/
  workflows/
    ingest.yml                        # Runs every 6 hours (0 */6 * * *) + workflow_dispatch
```

---

## 3. Data Model (Neon Postgres)

### 3.1 `sources` (Internal Only)
Never exposed in `/api/v1/*` responses or frontend HTML.

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` PK | Default `gen_random_uuid()` |
| `name` | `text` not null | Human label, e.g., `"Runway Greenhouse"` |
| `connector_type` | `text` not null | `greenhouse` \| `lever` \| `ashby` \| `remoteok` \| `weworkremotely` \| `remotive` \| `jobicy` \| `rss` \| `html_board` |
| `priority_tier` | `smallint` not null | `1` = direct company ATS (preferred canonical URL), `2` = niche creative board, `3` = general remote feed |
| `config` | `jsonb` not null | Connector-specific config (e.g., `{ "boardToken": "runwayml" }`, `{ "feedUrl": "..." }`) |
| `is_active` | `boolean` not null | Default `true` |
| `last_fetched_at` | `timestamptz` | Updated every attempt |
| `last_status` | `text` | `ok` \| `error` |
| `last_error` | `text` | Truncated error diagnostic |
| `consecutive_failures` | `integer` not null | Auto-pauses source (`is_active = false`) if `>= 10` |
| `created_at` | `timestamptz` not null | Default `now()` |

### 3.2 `jobs`

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` PK | Default `gen_random_uuid()` |
| `canonical_url` | `text` unique not null | Normalized apply URL (UTM/referral params stripped) |
| `fingerprint` | `text` not null | SHA-256 of normalized `company_slug \| core_title \| work_mode` |
| `content_hash` | `text` not null | SHA-256 of raw `title + description_text` to skip redundant Gemini calls |
| `source_id` | `uuid` FK -> `sources.id` | Internal attribution only |
| `source_priority` | `smallint` not null | Copied from winning source (`1` beats `2`/`3` on dedupe) |
| `title` | `text` not null | Job title |
| `company_name` | `text` not null | Extracted/normalized company name |
| `company_website` | `text` | Optional extracted domain/URL |
| `company_logo_url` | `text` | Optional logo URL |
| `location_raw` | `text` | Original location text (e.g., `"Remote - US/EU"`, `"Los Angeles, CA"`) |
| `work_mode` | `text` not null | `remote` \| `hybrid` \| `onsite` \| `unknown` |
| `region_tags` | `text[]` not null | Normalized regions (e.g., `["global", "us", "eu"]`) |
| `employment_type` | `text` not null | `full_time` \| `part_time` \| `contract` \| `freelance` \| `unknown` |
| `role_category` | `text` not null | `ai_video_editor` \| `video_editor` \| `social_media_manager` \| `photographer` \| `content_creator` \| `other_creative` |
| `ai_tools` | `text[]` not null | Normalized AI tools/skills (e.g., `["Runway", "Kling", "ComfyUI", "ElevenLabs"]`) |
| `ai_mention_source` | `text` not null | `title` \| `description_only` \| `none` |
| `experience_level` | `text` not null | `entry` \| `mid` \| `senior` \| `lead` \| `unknown` |
| `salary_min` | `integer` | Numeric lower bound (nullable) |
| `salary_max` | `integer` | Numeric upper bound (nullable) |
| `salary_currency` | `text` | ISO code (`USD`, `EUR`, `GBP`, etc.) |
| `salary_period` | `text` | `year` \| `month` \| `hour` \| `project` |
| `requirements` | `text[]` not null | 3–6 concise extracted requirements |
| `summary` | `text` not null | Clean 2–3 sentence overview |
| `description_text` | `text` not null | Sanitized plain-text job description |
| `relevance_score` | `smallint` not null | `0–100` LLM + heuristic creative relevance |
| `freshness_score` | `smallint` not null | `0–100` age-decayed score |
| `rank_score` | `real` not null | Precomputed weighted sort score |
| `posted_at` | `timestamptz` | Upstream publish date when available |
| `first_seen_at` | `timestamptz` not null | Default `now()` |
| `last_seen_at` | `timestamptz` not null | Refreshed whenever still present in feed |
| `last_verified_at` | `timestamptz` | Last HTTP/ATS active-link verification |
| `is_active` | `boolean` not null | Default `true`; flipped `false` on expiry/404 |
| `search_vector` | `tsvector` generated | Weighted FTS across `title` (A), `ai_tools` + `company_name` (B), `summary` + `description_text` (C) |

**Indexes on `jobs`:**
- Unique index on `canonical_url`
- Index on `(fingerprint, is_active)`
- Partial composite index on `(is_active, rank_score DESC, posted_at DESC)` where `is_active = true`
- Partial index on `(role_category, work_mode, employment_type)` where `is_active = true`
- GIN index on `ai_tools`
- GIN index on `search_vector`

### 3.3 `ingestion_runs`

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` PK | Default `gen_random_uuid()` |
| `trigger` | `text` not null | `github_actions` \| `cli` \| `cron_api` |
| `started_at` | `timestamptz` not null | Default `now()` |
| `finished_at` | `timestamptz` | Nullable until complete |
| `sources_checked` | `integer` not null | Count of active sources processed |
| `raw_fetched` | `integer` not null | Total listings retrieved |
| `pre_filtered` | `integer` not null | Listings passing Stage 1 filter |
| `llm_extracted` | `integer` not null | New/changed listings sent to Gemini |
| `deduped` | `integer` not null | Merged into existing active listings |
| `new_inserted` | `integer` not null | Newly created active jobs |
| `expired_marked` | `integer` not null | Jobs deactivated by link checker or >30d decay |
| `errors` | `jsonb` not null | Array of `{ sourceId, message }` |

---

## 4. Ingestion, AI Discovery & Deduplication Pipeline

### 4.1 Pluggable Source Connectors
Every connector implements:
```ts
export interface SourceConnector {
  readonly type: ConnectorType;
  fetchListings(source: SourceRecord): Promise<RawJobListing[]>;
}
```
Initial connectors (all zero-cost, public/structured):
- **ATS Public JSON APIs (`priority_tier = 1`):**
  - **Greenhouse** (`boards-api.greenhouse.io/v1/boards/{token}/jobs?content=true`)
  - **Lever** (`api.lever.co/v0/postings/{company}?mode=json`)
  - **Ashby** (`api.ashbyhq.com/posting-api/job-board/{boardName}`)
- **Open Remote JSON & RSS Feeds (`priority_tier = 3`):**
  - **RemoteOK** public JSON API
  - **We Work Remotely** category RSS feeds (Design/Creative/Marketing)
  - **Remotive** public API (`remotive.com/api/remote-jobs`)
  - **Jobicy** public RSS/API
  - **Generic RSS / Atom** adapter for agency/studio feeds
- **Niche Creative Boards (`priority_tier = 2`):**
  - Clean HTML/JSON board parser (`cheerio`) for scrape-friendly creative boards that allow automated fetching per `robots.txt`.

Per-source fetch guards: 15s request timeout, polite `User-Agent`, per-host rate limiting (300–500ms delay), and automatic circuit breaking after 10 consecutive failures.

### 4.2 Stage 1: Deterministic Pre-Filter (Zero Token Cost)
Before calling Gemini, `prefilter.ts` normalizes HTML -> clean text and evaluates `(title + descriptionText)`:
1. **Include if ANY match:**
   - **Creative role terms:** `video editor`, `ai video`, `post-production`, `premiere`, `after effects`, `davinci resolve`, `reels`, `shorts`, `tiktok editor`, `youtube editor`, `social media manager`, `social media strategist`, `content creator`, `ugc creator`, `photographer`, `photo editor`, `retoucher`, `creative producer`, `motion designer`.
   - **AI creative workflow terms:** `runway`, `kling`, `sora`, `pika`, `heygen`, `synthesia`, `luma dream machine`, `midjourney`, `comfyui`, `stable diffusion`, `flux`, `elevenlabs`, `descript`, `adobe firefly`, `capcut`, `generative ai video`, `ai avatar`, `lora`, `ai content`.
2. **Exclude hard false positives** (unless paired with explicit video/photo/social/content production terms): pure software engineering (`backend engineer`, `kubernetes`, `devops`), medical/nursing, accounting, warehouse/logistics.

### 4.3 Stage 2: Hash Cache + Gemini Structured Extraction
1. Compute `canonicalUrl` and `contentHash` (SHA-256 of normalized `title + descriptionText`).
2. Look up existing record in `jobs` by `canonicalUrl` or active `fingerprint`:
   - If found with **identical `contentHash`**: skip Gemini, update `last_seen_at = now()`, set `is_active = true`.
   - If new or updated `contentHash`: send truncated sanitized description (up to 8,000 chars) to **Gemini (`gemini-flash-3.5-lite`)** with structured JSON output validated by **Zod**.
3. **Gemini Extraction Contract:**
   - `isRelevantCreativeRole: boolean` — final semantic gate (drops false positives like "AI Sales Rep selling to video editors").
   - `roleCategory`, `employmentType`, `workMode`, `locationRaw`, `regionTags[]`, `experienceLevel`
   - `salaryMin`, `salaryMax`, `salaryCurrency`, `salaryPeriod` (null if undisclosed; never fabricated)
   - `companyName`, `companyWebsite`
   - `aiTools[]` (canonicalized tool names, e.g., `"ComfyUI"`, `"Runway"`, `"Midjourney"`)
   - `aiMentionSource`: `'title'` if AI/tool appears in the job title; `'description_only'` if only in the body/requirements; `'none'` if non-AI traditional creative role
   - `requirements[]` (3–6 concise requirements)
   - `summary` (2–3 crisp sentences)
   - `relevanceScore` (`0–100`)
4. Gemini calls run with bounded concurrency (e.g., 4 parallel requests) and exponential backoff on HTTP 429/503.

### 4.4 Canonicalization & Cross-Source Deduplication
1. **URL Canonicalization (`canonicalizeUrl`):**
   - Lowercases scheme/host, removes trailing slashes, strips tracking params (`utm_*`, `ref`, `source`, `fbclid`, `gclid`, `mc_cid`, `mc_eid`, `trk`), while preserving functional job IDs (`?gh_jid=`, `?id=`).
2. **Fingerprint (`computeFingerprint`):**
   - Normalizes company name (strips `Inc.`, `LLC`, `Ltd.`, punctuation) + normalized core title (strips parentheticals like `(Remote)` or `[Urgent]`) + `workMode`, then hashes with SHA-256.
3. **Merge Rule:**
   - On match by `canonicalUrl` OR active `fingerprint` (seen within last 45 days):
     - If incoming `source_priority < existing.source_priority` (e.g., direct Greenhouse ATS `1` beats aggregator `3`), promote the incoming `canonical_url` and `source_id` so users apply directly on the company's ATS page.
     - Merge union of `ai_tools`, fill missing salary/company website if newly available, and refresh `last_seen_at`.

---

## 5. Ranking, Freshness & Link Verification

### 5.1 Freshness & Composite Ranking
`freshnessScore` is computed from `coalesce(posted_at, first_seen_at)`:
- `<= 24 hours`: `100`
- `1–3 days`: `85`
- `3–7 days`: `65`
- `7–14 days`: `40`
- `14–30 days`: `20`
- `> 30 days`: `5` (and auto-archived if not refreshed in feeds)

`aiSignalBoost`:
- `ai_mention_source === 'description_only'` or `role_category === 'ai_video_editor'`: `100`
- `ai_mention_source === 'title'`: `90`
- `ai_tools.length > 0`: `80`
- `ai_mention_source === 'none'`: `25`

Composite `rankScore`:
```text
rankScore = (relevanceScore * 0.45) + (freshnessScore * 0.40) + (aiSignalBoost * 0.15) + (hasSalary ? 5 : 0)
```
Every ingestion run refreshes `freshnessScore` and `rankScore` across active jobs in SQL so time decay stays accurate even for listings without new edits.

### 5.2 Link Health Verification (`worker-check-links.ts`)
- Runs after ingestion (or on a daily schedule) for active jobs whose `last_verified_at` is null or older than 24 hours (capped at e.g. 150 checks/run to stay fast and polite).
- Performs an HTTP `HEAD` (falling back to `GET` on `405`) with a 10s timeout.
- Marks `is_active = false` if:
  - HTTP `404` or `410`
  - Redirects to a generic `/careers` root with no job ID
  - Body contains explicit closed-posting strings (e.g., `"this job is no longer available"`, `"no longer accepting applications"`, `"position has been filled"`).
- Also marks `is_active = false` if a source's feed stops returning the job for **> 7 consecutive days** (for full-snapshot ATS boards) or `first_seen_at` > 35 days without re-verification.

---

## 6. Public REST API (`/api/v1/*`)

Designed for both the Next.js frontend and future desktop/mobile clients (JSON responses, explicit CORS headers, zero internal `source_id` or scraper fields exposed).

### `GET /api/v1/jobs`
Query parameters:
- `q`: full-text search string (`websearch_to_tsquery`)
- `category`: comma-separated `role_category` values
- `employmentType`: comma-separated (`full_time`, `part_time`, `contract`, `freelance`)
- `workMode`: comma-separated (`remote`, `hybrid`, `onsite`)
- `experienceLevel`: comma-separated (`entry`, `mid`, `senior`, `lead`)
- `aiOnly`: `true` | `false` (filters `ai_mention_source != 'none'` OR `array_length(ai_tools, 1) > 0`)
- `hiddenAiOnly`: `true` | `false` (filters `ai_mention_source = 'description_only'`)
- `aiTool`: filter by specific tool (e.g., `Runway`, `ComfyUI`)
- `hasSalary`: `true` | `false`
- `postedWithin`: `24h` | `3d` | `7d` | `30d`
- `sort`: `relevant` (default, uses `rank_score DESC`) | `fresh` (`coalesce(posted_at, first_seen_at) DESC`) | `salary` (`salary_max DESC NULLS LAST`)
- `limit` (default `20`, max `50`), `cursor` (opaque offset/keyset token)

Response DTO (`PublicJobSummary`):
`id`, `title`, `companyName`, `companyWebsite`, `companyLogoUrl`, `location`, `workMode`, `regionTags`, `employmentType`, `roleCategory`, `aiTools`, `aiMentionSource`, `experienceLevel`, `salary` (`min`, `max`, `currency`, `period`), `requirements`, `summary`, `applyUrl` (`canonical_url`), `postedAt`, `firstSeenAt`, `rankScore`.

### `GET /api/v1/jobs/[id]`
Returns `PublicJobDetail` (same fields + sanitized `descriptionText`). Returns `404` if missing or `is_active = false`.

### `GET /api/v1/meta`
Returns live active counts grouped by `roleCategory`, `workMode`, `employmentType`, `hiddenAiCount`, and top 20 `aiTools` with counts (cached with short `Cache-Control: s-maxage=300`).

### `GET /api/v1/health`
Verifies Neon DB connectivity and returns last successful `ingestion_runs` timestamp.

---

## 7. Web Discovery UI

Clean, fast, distraction-free editorial listing interface:
- **Header & Search Bar:** Instant debounced search across titles, companies, descriptions, and AI tools.
- **Role Category Tabs:** `All Roles`, `AI Video Editor`, `Video Editor`, `Social Media Manager`, `Photographer`, `Content Creator` (with live counts).
- **Quick Filters & Toggles:**
  - Toggle pill: **AI Skills Required** and **Hidden AI in Description** (highlights roles where AI isn't in the title)
  - Dropdowns/pills: Work Mode (`Remote`, `Hybrid`, `Onsite`), Employment Type (`Full-Time`, `Contract`, `Freelance`), Experience Level, Salary Disclosed, Posted Within, Sort (`Top Ranked`, `Newest`, `Highest Salary`), AI Tool chips.
- **Job Cards:**
  - Role title, company name, location/work-mode badge, employment type, salary pill (when available), relative age (`3h ago`, `2d ago`).
  - Highlighted **`AI in Description`** badge when `aiMentionSource === 'description_only'`, plus up to 4 AI tool chips (`Runway`, `Kling`, `CapCut`, etc.).
  - Crisp 2-line summary.
- **Job Detail Drawer / Page (`/jobs/[id]`):**
  - Full requirements list, complete AI tools breakdown, sanitized readable description, and a prominent **`Apply on Company Site ↗`** button linking directly to `applyUrl` (`target="_blank" rel="noopener noreferrer"`).

---

## 8. GitHub Actions & Operations

### `.github/workflows/ingest.yml`
- Triggers: `schedule: [{ cron: '0 */6 * * *' }]` and `workflow_dispatch`.
- Steps: Checkout private repo -> Setup Node 20 -> `npm ci` -> `npx tsx scripts/worker-ingest.ts` -> `npx tsx scripts/worker-check-links.ts`.
- Required GitHub Repository Secrets: `DATABASE_URL`, `GEMINI_API_KEY`, optional `GEMINI_MODEL` (defaults to `gemini-flash-3.5-lite`).
- **60-day GitHub Actions inactivity note:** GitHub pauses scheduled workflows on repos with no commits for 60 days; pushing periodic source/feature updates or clicking "Run workflow" keeps it active.

---

## 9. Verification & Testing Strategy

- **Unit tests (Vitest):**
  - `canonicalize.test.ts`: URL tracking-param stripping, functional param retention (`gh_jid`), company/title normalization, cross-source fingerprint matching.
  - `prefilter.test.ts`: Positive matches on description-only AI tools, negative rejection of unrelated tech/non-creative roles.
  - `ranker.test.ts`: Freshness decay curve, `description_only` AI signal boost, composite `rankScore` ordering.
  - `connectors/*.test.ts`: Fixture-based parsing tests for Greenhouse, Lever, Ashby, RemoteOK, WWR RSS, Remotive, Jobicy.
  - `extractor.test.ts`: Mocked Gemini responses verifying Zod schema validation, retry/error handling, and fallback defaults.
- **Integration / API tests:**
  - `/api/v1/jobs` filtering, FTS query, sorting, pagination, and assertion that `sourceId` / `source_priority` / internal source metadata never appear in serialized responses.
- **Manual E2E verification:**
  - Seed sample sources -> run `worker-ingest.ts` -> confirm Neon rows, deduplication, and hidden-AI badges in UI -> verify outbound apply links strip UTM params.
