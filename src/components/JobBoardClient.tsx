"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Clapperboard, Database, Loader2, Sparkles } from "lucide-react";
import type { PublicMeta } from "@/db/queries";
import { FilterBar } from "./FilterBar";
import { JobCard } from "./JobCard";
import { JobDetailDrawer } from "./JobDetailDrawer";
import {
  DEFAULT_FILTERS,
  buildJobsApiSearchParams,
  hasActiveFilters,
  mergePaginatedJobs,
  type JobBoardFilters,
  type PublicJobCardData,
} from "./job-formatters";

export interface JobBoardClientProps {
  initialJobs: PublicJobCardData[];
  initialNextCursor: string | null;
  initialMeta: PublicMeta;
  initialFilters?: JobBoardFilters;
  dbUnavailable?: boolean;
}

interface JobsApiResponse {
  items: PublicJobCardData[];
  nextCursor: string | null;
}

export function shouldCommitLoadMoreResponse(params: {
  aborted: boolean;
  requestToken: number;
  currentToken: number;
  requestQueryString: string;
  currentQueryString: string;
}): boolean {
  return (
    !params.aborted &&
    params.requestToken === params.currentToken &&
    params.requestQueryString === params.currentQueryString
  );
}

export function JobBoardClient({
  initialJobs,
  initialNextCursor,
  initialMeta,
  initialFilters = DEFAULT_FILTERS,
  dbUnavailable = false,
}: JobBoardClientProps) {
  const [filters, setFilters] = useState<JobBoardFilters>(initialFilters);
  const [debouncedQ, setDebouncedQ] = useState<string>(initialFilters.q);
  const [jobs, setJobs] = useState<PublicJobCardData[]>(initialJobs);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [selectedJob, setSelectedJob] = useState<PublicJobCardData | null>(null);

  const initialParamsStringRef = useRef<string>(
    buildJobsApiSearchParams(initialFilters).toString(),
  );
  const isFirstFetchEffectRef = useRef(true);
  const loadMoreTokenRef = useRef(0);
  const activeQueryStringRef = useRef(initialParamsStringRef.current);
  const loadMoreControllerRef = useRef<AbortController | null>(null);

  const abortLoadMore = useCallback(() => {
    loadMoreTokenRef.current += 1;
    if (loadMoreControllerRef.current) {
      loadMoreControllerRef.current.abort();
      loadMoreControllerRef.current = null;
    }
    setIsLoadingMore(false);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQ(filters.q);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [filters.q]);

  const effectiveFilters = useMemo<JobBoardFilters>(
    () => ({
      ...filters,
      q: debouncedQ,
    }),
    [filters, debouncedQ],
  );

  const queryString = useMemo(
    () => buildJobsApiSearchParams(effectiveFilters).toString(),
    [effectiveFilters],
  );

  useEffect(() => {
    activeQueryStringRef.current = queryString;
    abortLoadMore();

    if (dbUnavailable) return;

    if (isFirstFetchEffectRef.current) {
      isFirstFetchEffectRef.current = false;
      if (retryCount === 0 && queryString === initialParamsStringRef.current) {
        return;
      }
    }

    const nextUrl = queryString ? `?${queryString}` : window.location.pathname;
    window.history.replaceState(null, "", nextUrl);

    const controller = new AbortController();
    setIsLoading(true);
    setFetchError(null);

    const apiUrl = queryString ? `/api/v1/jobs?${queryString}` : "/api/v1/jobs";

    fetch(apiUrl, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`Failed to fetch roles (${response.status})`);
        }
        return (await response.json()) as JobsApiResponse;
      })
      .then((data) => {
        if (controller.signal.aborted) {
          return;
        }
        setJobs(data.items);
        setNextCursor(data.nextCursor);
        setIsLoading(false);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        setFetchError(
          error instanceof Error ? error.message : "Could not refresh listings.",
        );
        setIsLoading(false);
      });

    return () => {
      controller.abort();
      abortLoadMore();
    };
  }, [queryString, dbUnavailable, retryCount, abortLoadMore]);

  const handleSearchChange = useCallback(
    (value: string) => {
      abortLoadMore();
      setFilters((prev) => ({ ...prev, q: value }));
    },
    [abortLoadMore],
  );

  const handleUpdateFilters = useCallback(
    (patch: Partial<JobBoardFilters>) => {
      abortLoadMore();
      setFilters((prev) => ({ ...prev, ...patch }));
    },
    [abortLoadMore],
  );

  const handleResetFilters = useCallback(() => {
    abortLoadMore();
    setFilters(DEFAULT_FILTERS);
    setDebouncedQ("");
  }, [abortLoadMore]);

  const handleLoadMore = async () => {
    if (!nextCursor || isLoadingMore || isLoading) return;

    abortLoadMore();

    const controller = new AbortController();
    loadMoreControllerRef.current = controller;
    const requestToken = loadMoreTokenRef.current;
    const requestQueryString = queryString;

    setIsLoadingMore(true);
    setFetchError(null);

    try {
      const params = buildJobsApiSearchParams(effectiveFilters, nextCursor);
      const response = await fetch(`/api/v1/jobs?${params.toString()}`, {
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(`Failed to load more roles (${response.status})`);
      }
      const data = (await response.json()) as JobsApiResponse;

      if (
        !shouldCommitLoadMoreResponse({
          aborted: controller.signal.aborted,
          requestToken,
          currentToken: loadMoreTokenRef.current,
          requestQueryString,
          currentQueryString: activeQueryStringRef.current,
        })
      ) {
        return;
      }

      setJobs((prev) => mergePaginatedJobs(prev, data.items));
      setNextCursor(data.nextCursor);
    } catch (error: unknown) {
      if (
        !shouldCommitLoadMoreResponse({
          aborted: controller.signal.aborted,
          requestToken,
          currentToken: loadMoreTokenRef.current,
          requestQueryString,
          currentQueryString: activeQueryStringRef.current,
        })
      ) {
        return;
      }
      setFetchError(
        error instanceof Error ? error.message : "Unable to load additional roles.",
      );
    } finally {
      if (loadMoreControllerRef.current === controller) {
        loadMoreControllerRef.current = null;
        setIsLoadingMore(false);
      }
    }
  };

  const filtersAreActive = hasActiveFilters(effectiveFilters);

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#141413]">
      <header className="border-b border-[#E6E2DA] bg-[#FAF9F6]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#141413] bg-[#141413] text-[#FAF9F6]">
                <Clapperboard className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#78746C]">
                  Creative &amp; AI Talent Index
                </p>
                <span className="text-lg font-bold tracking-tight text-[#141413]">
                  Frame &amp; Prompt
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
              <span className="rounded-full border border-[#E6E2DA] bg-white px-3 py-1 text-[#141413]">
                {initialMeta.totalActive} live roles
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#0F766E]/25 bg-[#0F766E]/10 px-3 py-1 text-[#0F766E]">
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                {initialMeta.hiddenAiCount} hidden AI briefs
              </span>
            </div>
          </div>

          <div className="max-w-3xl">
            <h1 className="text-3xl font-semibold tracking-tight text-[#141413] sm:text-4xl">
              Curated roles for video editors, creators &amp; AI-native visual storytellers.
            </h1>
            <p className="mt-2.5 text-sm leading-relaxed text-[#5C5A55] sm:text-base">
              Direct outbound applications to studio and company boards. Surface both
              explicit AI-native openings and traditional creative roles hiding AI
              workflows in the brief.
            </p>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
        <FilterBar
          filters={filters}
          meta={initialMeta}
          onSearchChange={handleSearchChange}
          onUpdateFilters={handleUpdateFilters}
          onResetFilters={handleResetFilters}
        />

        <div className="mt-6 flex items-center justify-between gap-4 border-b border-[#E6E2DA] pb-3">
          <p className="font-mono text-xs text-[#5C5A55]">
            {isLoading ? (
              <span className="inline-flex items-center gap-1.5 text-[#141413]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Updating listings...
              </span>
            ) : (
              <span>
                Showing <strong className="font-semibold text-[#141413]">{jobs.length}</strong>{" "}
                {jobs.length === 1 ? "role" : "roles"}
                {filtersAreActive ? " matching your filters" : ""}
              </span>
            )}
          </p>

          {effectiveFilters.hiddenAiOnly ? (
            <span className="font-mono text-[11px] text-[#0F766E]">
              Filtering: AI mentioned inside description only
            </span>
          ) : null}
        </div>

        {fetchError ? (
          <div
            role="alert"
            className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#B84A27]/35 bg-[#B84A27]/5 px-4 py-3 text-sm text-[#7A2E16]"
          >
            <span>{fetchError}</span>
            <button
              type="button"
              onClick={() => setRetryCount((prev) => prev + 1)}
              className="rounded-lg border border-[#B84A27]/30 bg-white px-3 py-1 text-xs font-medium text-[#B84A27] hover:bg-[#FAF9F6]"
            >
              Retry
            </button>
          </div>
        ) : null}

        {dbUnavailable ? (
          <section className="mt-6 rounded-2xl border border-[#E6E2DA] bg-white p-8">
            <div className="flex items-start gap-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E6E2DA] bg-[#FAF9F6] text-[#B84A27]">
                <Database className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="space-y-2">
                <h2 className="text-lg font-semibold text-[#141413]">
                  Job index not connected yet
                </h2>
                <p className="max-w-2xl text-sm leading-relaxed text-[#5C5A55]">
                  This discovery board is ready to serve live creative and AI roles once a
                  PostgreSQL database is configured via <code className="font-mono text-xs text-[#141413]">DATABASE_URL</code>.
                </p>
                <div className="pt-2 font-mono text-xs text-[#5C5A55]">
                  <p>1. Set DATABASE_URL in .env</p>
                  <p>2. Run npm run db:migrate &amp;&amp; npm run sources:seed</p>
                  <p>3. Run npm run worker:ingest to populate active listings</p>
                </div>
              </div>
            </div>
          </section>
        ) : jobs.length === 0 && !isLoading ? (
          <section className="mt-6 rounded-2xl border border-[#E6E2DA] bg-white px-6 py-12 text-center">
            <h2 className="text-lg font-semibold text-[#141413]">
              No roles match your current filters
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-[#5C5A55]">
              {filtersAreActive
                ? "Try broadening your search terms, clearing tool filters, or toggling off strict salary/AI constraints."
                : "No active roles are indexed yet. Check back after the next ingestion run."}
            </p>
            {filtersAreActive ? (
              <button
                type="button"
                onClick={handleResetFilters}
                className="mt-5 inline-flex items-center rounded-lg bg-[#141413] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#2E2D2A]"
              >
                Reset all filters
              </button>
            ) : null}
          </section>
        ) : (
          <div className="mt-6 space-y-4">
            {jobs.map((job) => (
              <JobCard
                key={job.id}
                job={job}
                isSelected={selectedJob?.id === job.id}
                onSelect={setSelectedJob}
              />
            ))}
          </div>
        )}

        {nextCursor && !dbUnavailable ? (
          <div className="mt-8 flex justify-center">
            <button
              type="button"
              onClick={handleLoadMore}
              disabled={isLoadingMore || isLoading}
              className="inline-flex items-center gap-2 rounded-xl border border-[#E6E2DA] bg-white px-5 py-2.5 text-sm font-medium text-[#141413] transition-colors hover:border-[#141413]/40 hover:bg-[#FAF9F6] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isLoadingMore ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Loading more roles...
                </>
              ) : (
                "Load More Roles"
              )}
            </button>
          </div>
        ) : null}
      </main>

      <footer className="mt-16 border-t border-[#E6E2DA] bg-white/60">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-4 py-6 text-xs text-[#5C5A55] sm:px-6 lg:px-8">
          <p className="font-mono">Frame &amp; Prompt — Direct Creative &amp; AI Role Discovery</p>
          <p>Every listing links directly to the hiring team&apos;s own application page.</p>
        </div>
      </footer>

      <JobDetailDrawer
        selectedJob={selectedJob}
        onClose={() => setSelectedJob(null)}
      />
    </div>
  );
}
