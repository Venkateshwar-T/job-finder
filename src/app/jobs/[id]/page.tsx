import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  ArrowUpRight,
  Database,
  ExternalLink,
} from "lucide-react";
import { getPublicJobById, type PublicJobDetail } from "@/db/queries";
import { FormattedJobBrief } from "@/components/FormattedJobBrief";
import { JobDetailMetadata } from "@/components/JobDetailBody";
import {
  formatRelativeTime,
  getCompanyInitials,
  getRelativeTimeBadgeTone,
  getSafeExternalUrl,
} from "@/components/job-formatters";

export const dynamic = "force-dynamic";

const loadJobSafe = cache(
  async (
    id: string,
  ): Promise<{ status: "ok"; job: PublicJobDetail | null } | { status: "db_unavailable" }> => {
    if (!process.env.DATABASE_URL) {
      return { status: "db_unavailable" };
    }
    try {
      const job = await getPublicJobById(id);
      return { status: "ok", job };
    } catch (error) {
      console.error("[JobDetailPage] Failed to fetch job:", error);
      return { status: "db_unavailable" };
    }
  },
);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const result = await loadJobSafe(id);
  if (result.status !== "ok" || !result.job) {
    return {
      title: "Role Brief — Frame & Prompt",
      description: "Video editing, creator, social media & marketing roles.",
    };
  }

  return {
    title: `${result.job.title} at ${result.job.companyName} — Frame & Prompt`,
    description: result.job.summary,
  };
}

export default async function JobDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const result = await loadJobSafe(id);

  if (result.status === "db_unavailable") {
    return (
      <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
        <header className="border-b border-[#E2E8F0] bg-white">
          <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-4 sm:px-6">
            <Link
              href="/"
              className="inline-flex items-center gap-2 text-sm font-medium text-[#0F172A] hover:text-[#1D4ED8]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to Frame &amp; Prompt
            </Link>
          </div>
        </header>
        <main className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-8">
            <div className="flex items-start gap-4">
              <Database className="mt-1 h-5 w-5 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
              <div>
                <h1 className="text-lg font-semibold text-[#0F172A]">
                  Job index not connected yet
                </h1>
                <p className="mt-2 text-sm text-[#475569]">
                  Configure <code className="font-mono text-xs text-[#0F172A]">DATABASE_URL</code> and
                  run migrations to view individual role pages.
                </p>
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (!result.job) {
    notFound();
  }

  const job = result.job;
  const applyHref = getSafeExternalUrl(job.applyUrl);
  const companySiteHref = getSafeExternalUrl(job.companyWebsite);
  const logoHref = getSafeExternalUrl(job.companyLogoUrl);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      <header className="sticky top-0 z-20 border-b border-[#E2E8F0] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-12 max-w-4xl items-center justify-between gap-3 px-3.5 sm:h-14 sm:px-6">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475569] transition-colors hover:text-[#0F172A] sm:gap-2 sm:text-sm"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            All Roles
          </Link>

          <Link href="/" className="inline-flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#0F172A] font-mono text-[10px] font-semibold text-white">
              FP
            </span>
            <span className="text-xs font-semibold tracking-tight text-[#0F172A] sm:text-sm">
              Frame &amp; Prompt
            </span>
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-3 py-4 sm:px-6 sm:py-8">
        <article className="rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-10">
          <div className="flex flex-col gap-4 border-b border-[#E2E8F0] pb-5 sm:flex-row sm:items-start sm:justify-between sm:gap-6 sm:pb-7">
            <div className="flex items-start gap-3 sm:gap-4">
              {logoHref ? (
                <img
                  src={logoHref}
                  alt={`${job.companyName} logo`}
                  width={52}
                  height={52}
                  decoding="async"
                  className="h-11 w-11 shrink-0 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] object-contain p-1 sm:h-13 sm:w-13 sm:p-1.5"
                />
              ) : (
                <div
                  aria-hidden="true"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] font-mono text-xs font-semibold text-[#0F172A] sm:h-13 sm:w-13 sm:text-sm"
                >
                  {getCompanyInitials(job.companyName)}
                </div>
              )}

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#475569] sm:text-sm">
                  <span className="font-semibold text-[#0F172A]">{job.companyName}</span>
                  {companySiteHref ? (
                    <a
                      href={companySiteHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 text-xs text-[#475569] underline decoration-[#CBD5E1] underline-offset-2 hover:text-[#1D4ED8]"
                    >
                      Company site
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  ) : null}
                  {(() => {
                    const timeBadge = getRelativeTimeBadgeTone(job.postedAt, job.firstSeenAt);
                    return (
                      <time suppressHydrationWarning className={timeBadge.className}>
                        {timeBadge.isFreshHighlight ? (
                          <span
                            aria-hidden="true"
                            className="h-1.5 w-1.5 rounded-full bg-[#10B981]"
                          />
                        ) : null}
                        {formatRelativeTime(job.postedAt, job.firstSeenAt)}
                      </time>
                    );
                  })()}
                </div>

                <h1 className="mt-1.5 text-xl font-semibold leading-snug tracking-tight text-[#0F172A] sm:text-3xl">
                  {job.title}
                </h1>
              </div>
            </div>

            {applyHref ? (
              <a
                href={applyHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 w-full shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-5 text-sm font-medium text-white transition-[background-color,transform] duration-150 ease-out hover:bg-[#1E40AF] active:scale-[0.98] sm:h-auto sm:w-auto sm:py-2.5"
              >
                Apply on Company Site
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </a>
            ) : null}
          </div>

          <div className="mt-4 sm:mt-6">
            <JobDetailMetadata job={job} badgeBgClass="bg-[#F8FAFC]" />
          </div>

          <section className="mt-6 border-t border-[#E2E8F0] pt-5 sm:mt-8 sm:pt-7">
            <h2 className="font-mono text-[11px] font-semibold uppercase tracking-widest text-[#64748B]">
              Role Brief
            </h2>
            <div className="mt-3 sm:mt-4">
              <FormattedJobBrief text={job.descriptionText || job.summary} />
            </div>
          </section>

          {applyHref ? (
            <div className="mt-7 flex flex-col gap-3 border-t border-[#E2E8F0] pt-5 sm:mt-10 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-4 sm:pt-6">
              <p className="text-xs text-[#475569]">
                Apply directly on {job.companyName}&apos;s hiring page.
              </p>
              <a
                href={applyHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-5 text-sm font-medium text-white transition-[background-color,transform] duration-150 ease-out hover:bg-[#1E40AF] active:scale-[0.98] sm:h-auto sm:w-auto sm:py-2.5"
              >
                Apply on Company Site
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </a>
            </div>
          ) : null}
        </article>
      </main>
    </div>
  );
}
