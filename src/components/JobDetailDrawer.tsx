"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type MutableRefObject } from "react";
import {
  ArrowUpRight,
  Check,
  ExternalLink,
  Link2,
  X,
} from "lucide-react";
import { FormattedJobBrief } from "./FormattedJobBrief";
import { JobDetailMetadata } from "./JobDetailBody";
import {
  formatRelativeTime,
  getCompanyInitials,
  getRelativeTimeBadgeTone,
  getSafeExternalUrl,
  type PublicJobCardData,
  type PublicJobDetailData,
} from "./job-formatters";

export interface JobDetailDrawerProps {
  selectedJob: PublicJobCardData | null;
  onClose: () => void;
  detailCacheRef?: MutableRefObject<Map<string, PublicJobDetailData>>;
}

export function clearScheduledTimer(
  timerRef: { current: number | null },
  clearFn: (id: number) => void = window.clearTimeout,
): void {
  if (timerRef.current !== null) {
    clearFn(timerRef.current);
    timerRef.current = null;
  }
}

export function restoreFocusElement(element: HTMLElement | null): void {
  if (element && element.isConnected && typeof element.focus === "function") {
    element.focus();
  }
}

export function JobDetailDrawer({
  selectedJob,
  onClose,
  detailCacheRef,
}: JobDetailDrawerProps) {
  const [detail, setDetail] = useState<PublicJobDetailData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [retryToken, setRetryToken] = useState(0);

  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const copyTimeoutRef = useRef<number | null>(null);

  const selectedId = selectedJob?.id ?? null;
  const isOpen = selectedId !== null;

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      setError(null);
      setLoading(false);
      return;
    }

    const cached = detailCacheRef?.current.get(selectedId);
    if (cached && retryToken === 0) {
      setDetail(cached);
      setError(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setDetail(null);

    fetch(`/api/v1/jobs/${encodeURIComponent(selectedId)}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`Unable to load job brief (${response.status})`);
        }
        return (await response.json()) as PublicJobDetailData;
      })
      .then((data) => {
        if (detailCacheRef) {
          if (detailCacheRef.current.size >= 25) {
            const firstKey = detailCacheRef.current.keys().next().value;
            if (firstKey) detailCacheRef.current.delete(firstKey);
          }
          detailCacheRef.current.set(selectedId, data);
        }
        setDetail(data);
        setLoading(false);
      })
      .catch((fetchError: unknown) => {
        if (controller.signal.aborted) return;
        setError(
          fetchError instanceof Error
            ? fetchError.message
            : "Unable to load full role description.",
        );
        setLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [selectedId, retryToken, detailCacheRef]);

  useEffect(() => {
    setCopied(false);
    clearScheduledTimer(copyTimeoutRef);
    return () => {
      clearScheduledTimer(copyTimeoutRef);
    };
  }, [selectedId]);

  useEffect(() => {
    if (!isOpen) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    closeButtonRef.current?.focus();

    return () => {
      const previousElement = previousFocusRef.current;
      previousFocusRef.current = null;
      restoreFocusElement(previousElement);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!selectedId) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [selectedId, onClose]);

  if (!selectedJob) {
    return null;
  }

  const activeJob: PublicJobCardData | PublicJobDetailData = detail ?? selectedJob;
  const applyHref = getSafeExternalUrl(activeJob.applyUrl);
  const companySiteHref = getSafeExternalUrl(activeJob.companyWebsite);
  const logoHref = getSafeExternalUrl(activeJob.companyLogoUrl);

  const handleCopyPermalink = async () => {
    try {
      const shareUrl = `${window.location.origin}/jobs/${activeJob.id}`;
      await navigator.clipboard.writeText(shareUrl);
      clearScheduledTimer(copyTimeoutRef);
      setCopied(true);
      copyTimeoutRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimeoutRef.current = null;
      }, 1800);
    } catch {
      clearScheduledTimer(copyTimeoutRef);
      setCopied(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drawer-job-title"
    >
      <div
        className="fixed inset-0 bg-[#0F172A]/40 backdrop-blur-[2px] transition-opacity duration-200 ease-out"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside className="relative z-10 flex h-full w-full max-w-2xl flex-col border-l border-[#E2E8F0] bg-[#F8FAFC] shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] bg-white px-4 py-3.5 sm:gap-4 sm:px-6 sm:py-5">
          <div className="flex min-w-0 flex-1 items-start gap-3 sm:gap-3.5">
            {logoHref ? (
              <img
                src={logoHref}
                alt={`${activeJob.companyName} logo`}
                width={44}
                height={44}
                decoding="async"
                className="h-9 w-9 shrink-0 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] object-contain p-1 sm:h-11 sm:w-11"
              />
            ) : (
              <div
                aria-hidden="true"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#F1F5F9] font-mono text-[11px] font-semibold text-[#0F172A] sm:h-11 sm:w-11 sm:text-xs"
              >
                {getCompanyInitials(activeJob.companyName)}
              </div>
            )}

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#475569]">
                <span className="font-semibold text-[#0F172A]">{activeJob.companyName}</span>
                {companySiteHref ? (
                  <a
                    href={companySiteHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 text-[#475569] underline decoration-[#CBD5E1] underline-offset-2 hover:text-[#1D4ED8]"
                  >
                    Website
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                ) : null}
                {(() => {
                  const timeBadge = getRelativeTimeBadgeTone(
                    activeJob.postedAt,
                    activeJob.firstSeenAt,
                  );
                  return (
                    <time suppressHydrationWarning className={timeBadge.className}>
                      {timeBadge.isFreshHighlight ? (
                        <span
                          aria-hidden="true"
                          className="h-1.5 w-1.5 rounded-full bg-[#10B981]"
                        />
                      ) : null}
                      {formatRelativeTime(activeJob.postedAt, activeJob.firstSeenAt)}
                    </time>
                  );
                })()}
              </div>

              <h2
                id="drawer-job-title"
                className="mt-1 text-base font-semibold leading-snug tracking-tight text-[#0F172A] sm:text-xl"
              >
                {activeJob.title}
              </h2>
            </div>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close role details"
            className="shrink-0 rounded-lg border border-[#E2E8F0] bg-white p-1.5 text-[#475569] transition-[border-color,color,transform] duration-150 ease-out hover:border-[#CBD5E1] hover:text-[#0F172A] active:scale-[0.97] sm:p-2"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:space-y-6 sm:px-6 sm:py-6">
          <JobDetailMetadata job={activeJob} badgeBgClass="bg-white" />

          <section>
            <h3 className="font-mono text-[11px] font-semibold uppercase tracking-widest text-[#64748B]">
              Role Brief
            </h3>

            {loading ? (
              <div className="mt-2.5 space-y-3 rounded-xl border border-[#E2E8F0] bg-white p-4 sm:mt-3 sm:p-5">
                <p className="text-sm leading-relaxed text-[#475569]">{selectedJob.summary}</p>
                <div className="space-y-2 pt-2">
                  <div className="h-3 w-full animate-pulse rounded bg-[#E2E8F0]" />
                  <div className="h-3 w-11/12 animate-pulse rounded bg-[#E2E8F0]" />
                  <div className="h-3 w-4/5 animate-pulse rounded bg-[#E2E8F0]" />
                </div>
              </div>
            ) : error ? (
              <div className="mt-2.5 space-y-3 rounded-xl border border-red-200 bg-white p-4 sm:mt-3 sm:p-5">
                <p className="text-sm text-[#475569]">{selectedJob.summary}</p>
                <div className="flex items-center justify-between gap-3 border-t border-[#E2E8F0] pt-3">
                  <span className="text-xs text-red-700">{error}</span>
                  <button
                    type="button"
                    onClick={() => setRetryToken((prev) => prev + 1)}
                    className="rounded-md border border-[#E2E8F0] px-2.5 py-1 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
                  >
                    Retry
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-2.5 rounded-xl border border-[#E2E8F0] bg-white p-4 sm:mt-3 sm:p-6">
                <FormattedJobBrief text={detail?.descriptionText || activeJob.summary} />
              </div>
            )}
          </section>
        </div>

        <footer className="flex flex-col gap-2 border-t border-[#E2E8F0] bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-6 sm:py-4">
          {applyHref ? (
            <a
              href={applyHref}
              target="_blank"
              rel="noopener noreferrer"
              className="order-1 inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 text-sm font-medium text-white transition-[background-color,transform] duration-150 ease-out hover:bg-[#1E40AF] active:scale-[0.98] sm:order-2 sm:h-auto sm:w-auto sm:py-2.5"
            >
              Apply on Company Site
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </a>
          ) : null}

          <div className="order-2 grid w-full grid-cols-2 gap-2 sm:order-1 sm:flex sm:w-auto sm:items-center">
            <Link
              href={`/jobs/${activeJob.id}`}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-xs font-medium text-[#0F172A] transition-[border-color,transform] duration-150 ease-out hover:border-[#CBD5E1] active:scale-[0.98]"
            >
              Open Permalink
            </Link>

            <button
              type="button"
              onClick={handleCopyPermalink}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 text-xs font-medium text-[#475569] transition-[border-color,color,transform] duration-150 ease-out hover:border-[#CBD5E1] hover:text-[#0F172A] active:scale-[0.98]"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#1D4ED8]" aria-hidden="true" />
                  Copied
                </>
              ) : (
                <>
                  <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy Link
                </>
              )}
            </button>
          </div>
        </footer>
      </aside>
    </div>
  );
}
