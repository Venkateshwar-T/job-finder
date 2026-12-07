"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Database, Loader2 } from "lucide-react";
import type { PublicMeta } from "@/db/queries";
import { FilterBar } from "./FilterBar";
import { JobCard } from "./JobCard";
import { JobDetailDrawer } from "./JobDetailDrawer";
import {
  DEFAULT_FILTERS,
  buildJobsApiSearchParams,
  hasActiveFilters,
  mergePaginatedJobs,
  resetBoardFilters,
  type JobBoardFilters,
  type PublicJobCardData,
  type PublicJobDetailData,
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
  const detailCacheRef = useRef<Map<string, PublicJobDetailData>>(new Map());
  const prefetchInFlightRef = useRef<Set<string>>(new Set());

  const abortLoadMore = useCallback(() => {
    loadMoreTokenRef.current += 1;
    if (loadMoreControllerRef.current) {
      loadMoreControllerRef.current.abort();
      loadMoreControllerRef.current = null;
    }
    setIsLoadingMore(false);
  }, []);

  const handlePrefetchJob = useCallback((jobId: string) => {
    if (
      detailCacheRef.current.has(jobId) ||
      prefetchInFlightRef.current.has(jobId)
    ) {
      return;
    }
    prefetchInFlightRef.current.add(jobId);
    fetch(`/api/v1/jobs/${encodeURIComponent(jobId)}`)
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as PublicJobDetailData;
        if (detailCacheRef.current.size >= 25) {
          const firstKey = detailCacheRef.current.keys().next().value;
          if (firstKey) detailCacheRef.current.delete(firstKey);
        }
        detailCacheRef.current.set(jobId, data);
      })
      .catch(() => {})
      .finally(() => {
        prefetchInFlightRef.current.delete(jobId);
      });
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
    setFilters((prev) => resetBoardFilters(prev));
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
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      <header className="border-b border-[#E2E8F0] bg-white">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-7 w-7 items-center justify-center rounded-md bg-[#0F172A] font-mono text-[11px] font-semibold tracking-tight text-white"
            >
              FP
            </span>
            <h1 className="text-sm font-semibold tracking-tight text-[#0F172A] sm:text-base">
              Frame &amp; Prompt
            </h1>
            <span className="hidden text-xs text-[#64748B] sm:inline">
              · Video Editing, Creators &amp; Social Marketing Jobs
            </span>
          </div>

          <div className="flex items-center gap-2 font-mono text-xs tabular-nums">
            <span className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 text-[#0F172A]">
              {initialMeta.totalActive} active roles
            </span>
          </div>
        </div>
      </header>

      <FilterBar
        filters={filters}
        meta={initialMeta}
        onSearchChange={handleSearchChange}
        onUpdateFilters={handleUpdateFilters}
        onResetFilters={handleResetFilters}
      />

      <main className="mx-auto max-w-5xl px-4 py-5 sm:px-6 lg:px-8">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 font-mono text-xs text-[#475569] tabular-nums">
            {isLoading ? (
              <span className="inline-flex items-center gap-1.5 text-[#0F172A]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Updating roles...
              </span>
            ) : (
              <>
                <span>
                  Showing <strong className="font-semibold text-[#0F172A]">{jobs.length}</strong>{" "}
                  {jobs.length === 1 ? "role" : "roles"}
                  {filtersAreActive || effectiveFilters.region !== "" ? " matching filters" : ""}
                </span>
                {filtersAreActive ? (
                  <>
                    <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="font-sans text-xs font-medium text-[#1D4ED8] hover:underline"
                    >
                      Clear filters
                    </button>
                  </>
                ) : null}
              </>
            )}
          </div>
        </div>

        {fetchError ? (
          <div
            role="alert"
            className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
          >
            <span>{fetchError}</span>
            <button
              type="button"
              onClick={() => setRetryCount((prev) => prev + 1)}
              className="rounded-lg border border-red-200 bg-white px-3 py-1 text-xs font-medium text-red-800 hover:bg-red-50"
            >
              Retry
            </button>
          </div>
        ) : null}

        {dbUnavailable ? (
          <section className="rounded-xl border border-[#E2E8F0] bg-white p-8">
            <div className="flex items-start gap-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#1D4ED8]">
                <Database className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="space-y-2">
                <h2 className="text-base font-semibold text-[#0F172A]">
                  Job index not connected yet
                </h2>
                <p className="max-w-2xl text-sm leading-relaxed text-[#475569]">
                  Configure <code className="font-mono text-xs text-[#0F172A]">DATABASE_URL</code>{" "}
                  in <code className="font-mono text-xs text-[#0F172A]">.env</code> to display live
                  roles.
                </p>
                <div className="pt-1 font-mono text-xs text-[#475569]">
                  <p>1. npm run db:migrate &amp;&amp; npm run sources:seed</p>
                  <p>2. npm run worker:ingest</p>
                </div>
              </div>
            </div>
          </section>
        ) : jobs.length === 0 && !isLoading ? (
          <section className="rounded-xl border border-[#E2E8F0] bg-white px-6 py-12 text-center">
            <h2 className="text-base font-semibold text-[#0F172A]">
              No roles match your current filters
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-[#475569]">
              {filtersAreActive
                ? "Try clearing your search, category, or tool filters to see all roles in this region."
                : effectiveFilters.region !== ""
                  ? "No active roles found in this region right now. Try switching back to All Regions."
                  : "No active roles are indexed yet. Check back after the next ingestion run."}
            </p>
            {filtersAreActive ? (
              <button
                type="button"
                onClick={handleResetFilters}
                className="mt-5 inline-flex items-center rounded-lg bg-[#0F172A] px-4 py-2 text-xs font-medium text-white transition-[background-color,transform] duration-150 hover:bg-[#1E293B] active:scale-[0.98]"
              >
                Reset filters
              </button>
            ) : null}
          </section>
        ) : (
          <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white divide-y divide-[#E2E8F0]">
            {jobs.map((job) => (
              <JobCard
                key={job.id}
                job={job}
                isSelected={selectedJob?.id === job.id}
                onSelect={setSelectedJob}
                onPrefetch={handlePrefetchJob}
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
              className="inline-flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-5 py-2.5 text-sm font-medium text-[#0F172A] transition-[border-color,background-color,transform] duration-150 ease-out hover:border-[#CBD5E1] hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-60 active:scale-[0.98]"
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

      <footer className="mt-14 border-t border-[#E2E8F0] bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-4 py-5 text-xs text-[#64748B] sm:px-6 lg:px-8">
          <p className="font-mono">Frame &amp; Prompt</p>
          <p>Direct links to original company application pages.</p>
        </div>
      </footer>

      <JobDetailDrawer
        selectedJob={selectedJob}
        onClose={() => setSelectedJob(null)}
        detailCacheRef={detailCacheRef}
      />
    </div>
  );
}
