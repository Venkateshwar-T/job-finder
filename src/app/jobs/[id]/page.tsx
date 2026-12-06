import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  ArrowUpRight,
  Clapperboard,
  Database,
  ExternalLink,
} from "lucide-react";
import { getPublicJobById, type PublicJobDetail } from "@/db/queries";
import { JobDetailMetadata } from "@/components/JobDetailBody";
import {
  formatRelativeTime,
  getCompanyInitials,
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
      description: "Curated creative, video editing, and AI-enabled job opportunities.",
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
      <div className="min-h-screen bg-[#FAF9F6] text-[#141413]">
        <header className="border-b border-[#E6E2DA] bg-white">
          <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-4 sm:px-6">
            <Link
              href="/"
              className="inline-flex items-center gap-2 text-sm font-medium text-[#141413] hover:text-[#B84A27]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to Frame &amp; Prompt
            </Link>
          </div>
        </header>
        <main className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
          <div className="rounded-2xl border border-[#E6E2DA] bg-white p-8">
            <div className="flex items-start gap-4">
              <Database className="mt-1 h-5 w-5 shrink-0 text-[#B84A27]" aria-hidden="true" />
              <div>
                <h1 className="text-lg font-semibold text-[#141413]">
                  Job index not connected yet
                </h1>
                <p className="mt-2 text-sm text-[#5C5A55]">
                  Configure <code className="font-mono text-xs text-[#141413]">DATABASE_URL</code> and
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
    <div className="min-h-screen bg-[#FAF9F6] text-[#141413]">
      <header className="border-b border-[#E6E2DA] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm font-medium text-[#5C5A55] transition-colors hover:text-[#141413]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            All Roles
          </Link>

          <Link href="/" className="inline-flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#141413] text-[#FAF9F6]">
              <Clapperboard className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <span className="text-sm font-bold tracking-tight text-[#141413]">
              Frame &amp; Prompt
            </span>
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <article className="rounded-2xl border border-[#E6E2DA] bg-white p-6 sm:p-10">
          <div className="flex flex-col gap-6 border-b border-[#F1EDE5] pb-8 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-4">
              {logoHref ? (
                <img
                  src={logoHref}
                  alt={`${job.companyName} logo`}
                  className="h-14 w-14 shrink-0 rounded-xl border border-[#E6E2DA] bg-[#FAF9F6] object-contain p-1.5"
                />
              ) : (
                <div
                  aria-hidden="true"
                  className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-[#E6E2DA] bg-[#FAF9F6] font-mono text-sm font-semibold text-[#141413]"
                >
                  {getCompanyInitials(job.companyName)}
                </div>
              )}

              <div>
                <div className="flex flex-wrap items-center gap-2 text-sm text-[#5C5A55]">
                  <span className="font-semibold text-[#141413]">{job.companyName}</span>
                  {companySiteHref ? (
                    <a
                      href={companySiteHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 text-xs text-[#5C5A55] underline decoration-[#D4CEC3] underline-offset-2 hover:text-[#141413]"
                    >
                      Company site
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  ) : null}
                  <span aria-hidden="true" className="text-[#D4CEC3]">
                    /
                  </span>
                  <span className="font-mono text-xs">
                    {formatRelativeTime(job.postedAt, job.firstSeenAt)}
                  </span>
                </div>

                <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[#141413] sm:text-3xl">
                  {job.title}
                </h1>
              </div>
            </div>

            {applyHref ? (
              <a
                href={applyHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#B84A27] px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-[#9D3C1D]"
              >
                Apply on Company Site
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </a>
            ) : null}
          </div>

          <div className="mt-6">
            <JobDetailMetadata job={job} badgeBgClass="bg-[#FAF9F6]" />
          </div>

          <section className="mt-8">
            <h2 className="font-mono text-[11px] font-semibold uppercase tracking-widest text-[#78746C]">
              Full Role Description
            </h2>
            <div className="mt-3 max-w-prose whitespace-pre-line text-sm leading-relaxed text-[#2A2926]">
              {job.descriptionText || job.summary}
            </div>
          </section>

          {applyHref ? (
            <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-[#F1EDE5] pt-6">
              <p className="text-xs text-[#5C5A55]">
                Apply directly on {job.companyName}&apos;s hiring page.
              </p>
              <a
                href={applyHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#B84A27] px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-[#9D3C1D]"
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
