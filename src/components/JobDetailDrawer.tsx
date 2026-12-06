"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Check,
  ExternalLink,
  Link2,
  X,
} from "lucide-react";
import { JobDetailMetadata } from "./JobDetailBody";
import {
  formatRelativeTime,
  getCompanyInitials,
  getSafeExternalUrl,
  type PublicJobCardData,
  type PublicJobDetailData,
} from "./job-formatters";

export interface JobDetailDrawerProps {
  selectedJob: PublicJobCardData | null;
  onClose: () => void;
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

export function JobDetailDrawer({ selectedJob, onClose }: JobDetailDrawerProps) {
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
  }, [selectedId, retryToken]);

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
        className="fixed inset-0 bg-[#141413]/40 backdrop-blur-[2px] transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside className="relative z-10 flex h-full w-full max-w-2xl flex-col border-l border-[#E6E2DA] bg-[#FAF9F6] shadow-2xl">
        <header className="flex items-start justify-between gap-4 border-b border-[#E6E2DA] bg-white px-6 py-5">
          <div className="flex min-w-0 items-start gap-3.5">
            {logoHref ? (
              <img
                src={logoHref}
                alt={`${activeJob.companyName} logo`}
                className="h-12 w-12 shrink-0 rounded-lg border border-[#E6E2DA] bg-[#FAF9F6] object-contain p-1"
              />
            ) : (
              <div
                aria-hidden="true"
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-[#E6E2DA] bg-[#FAF9F6] font-mono text-xs font-semibold text-[#141413]"
              >
                {getCompanyInitials(activeJob.companyName)}
              </div>
            )}

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#5C5A55]">
                <span className="font-semibold text-[#141413]">{activeJob.companyName}</span>
                {companySiteHref ? (
                  <a
                    href={companySiteHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 text-[#5C5A55] underline decoration-[#D4CEC3] underline-offset-2 hover:text-[#141413]"
                  >
                    Website
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                ) : null}
                <span aria-hidden="true" className="text-[#D4CEC3]">
                  /
                </span>
                <span className="font-mono text-[11px]">
                  {formatRelativeTime(activeJob.postedAt, activeJob.firstSeenAt)}
                </span>
              </div>

              <h2
                id="drawer-job-title"
                className="mt-1 text-xl font-semibold tracking-tight text-[#141413]"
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
            className="rounded-lg border border-[#E6E2DA] bg-white p-2 text-[#5C5A55] transition-colors hover:border-[#CBC4B8] hover:text-[#141413]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
          <JobDetailMetadata job={activeJob} badgeBgClass="bg-white" />

          <section>
            <h3 className="font-mono text-[11px] font-semibold uppercase tracking-widest text-[#78746C]">
              Role Brief
            </h3>

            {loading ? (
              <div className="mt-3 space-y-3 rounded-xl border border-[#E6E2DA] bg-white p-5">
                <p className="text-sm leading-relaxed text-[#5C5A55]">{selectedJob.summary}</p>
                <div className="space-y-2 pt-2">
                  <div className="h-3 w-full animate-pulse rounded bg-[#ECE8DF]" />
                  <div className="h-3 w-11/12 animate-pulse rounded bg-[#ECE8DF]" />
                  <div className="h-3 w-4/5 animate-pulse rounded bg-[#ECE8DF]" />
                </div>
              </div>
            ) : error ? (
              <div className="mt-3 space-y-3 rounded-xl border border-[#B84A27]/30 bg-white p-5">
                <p className="text-sm text-[#5C5A55]">{selectedJob.summary}</p>
                <div className="flex items-center justify-between gap-3 border-t border-[#F1EDE5] pt-3">
                  <span className="text-xs text-[#B84A27]">{error}</span>
                  <button
                    type="button"
                    onClick={() => setRetryToken((prev) => prev + 1)}
                    className="rounded-md border border-[#E6E2DA] px-2.5 py-1 text-xs font-medium text-[#141413] hover:bg-[#FAF9F6]"
                  >
                    Retry
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-3 rounded-xl border border-[#E6E2DA] bg-white p-5">
                <div className="max-w-prose whitespace-pre-line text-sm leading-relaxed text-[#2A2926]">
                  {detail?.descriptionText || activeJob.summary}
                </div>
              </div>
            )}
          </section>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E6E2DA] bg-white px-6 py-4">
          <div className="flex items-center gap-2">
            <Link
              href={`/jobs/${activeJob.id}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E2DA] bg-[#FAF9F6] px-3 py-2 text-xs font-medium text-[#141413] transition-colors hover:border-[#CBC4B8]"
            >
              Open Permalink
            </Link>

            <button
              type="button"
              onClick={handleCopyPermalink}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E2DA] bg-white px-3 py-2 text-xs font-medium text-[#5C5A55] transition-colors hover:border-[#CBC4B8] hover:text-[#141413]"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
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

          {applyHref ? (
            <a
              href={applyHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#B84A27] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#9D3C1D]"
            >
              Apply on Company Site
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </a>
          ) : null}
        </footer>
      </aside>
    </div>
  );
}
