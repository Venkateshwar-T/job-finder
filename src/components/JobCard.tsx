import { memo } from "react";
import { ArrowUpRight, MapPin } from "lucide-react";
import {
  formatEmploymentType,
  formatExperienceLevel,
  formatRelativeTime,
  formatRoleCategory,
  formatSalary,
  formatWorkMode,
  getCompanyInitials,
  getSafeExternalUrl,
  partitionAiTools,
  type PublicJobCardData,
} from "./job-formatters";

export interface JobCardProps {
  job: PublicJobCardData;
  onSelect?: (job: PublicJobCardData) => void;
  onPrefetch?: (jobId: string) => void;
  isSelected?: boolean;
}

function JobCardBase({
  job,
  onSelect,
  onPrefetch,
  isSelected = false,
}: JobCardProps) {
  const salaryText = formatSalary(job.salary);
  const isSalaryDisclosed =
    job.salary !== null && (job.salary.min !== null || job.salary.max !== null);
  const publishedSource = job.postedAt ?? job.firstSeenAt;
  const publishedDateTime =
    publishedSource instanceof Date
      ? publishedSource.toISOString()
      : String(publishedSource);
  const relativeTime = formatRelativeTime(job.postedAt, job.firstSeenAt);
  const { visible: visibleTools, overflowCount } = partitionAiTools(job.aiTools, 4);
  const applyHref = getSafeExternalUrl(job.applyUrl);
  const logoHref = getSafeExternalUrl(job.companyLogoUrl);

  const metaLine: string[] = [
    formatWorkMode(job.workMode),
    formatEmploymentType(job.employmentType),
  ];
  if (job.experienceLevel !== "unknown") {
    metaLine.push(formatExperienceLevel(job.experienceLevel));
  }

  return (
    <article
      onMouseEnter={onPrefetch ? () => onPrefetch(job.id) : undefined}
      onFocus={onPrefetch ? () => onPrefetch(job.id) : undefined}
      className={`group relative px-4 py-4 transition-colors duration-150 ease-out [content-visibility:auto] [contain-intrinsic-size:auto_152px] sm:px-6 sm:py-5 ${
        isSelected
          ? "bg-[#EFF6FF]/55 shadow-[inset_3px_0_0_#1D4ED8]"
          : "bg-white hover:bg-[#F8FAFC]"
      }`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-1 items-start gap-3.5">
          {logoHref ? (
            <img
              src={logoHref}
              alt={`${job.companyName} logo`}
              width={40}
              height={40}
              loading="lazy"
              decoding="async"
              className="mt-0.5 h-10 w-10 shrink-0 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] object-contain p-1"
            />
          ) : (
            <div
              aria-hidden="true"
              className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#F1F5F9] font-mono text-xs font-semibold tracking-wider text-[#0F172A]"
            >
              {getCompanyInitials(job.companyName)}
            </div>
          )}

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#475569]">
              <span className="font-semibold text-[#0F172A]">{job.companyName}</span>
              {job.location ? (
                <>
                  <span aria-hidden="true" className="text-[#CBD5E1]">
                    ·
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3 w-3 shrink-0 text-[#64748B]" aria-hidden="true" />
                    <span className="max-w-[230px] truncate">{job.location}</span>
                  </span>
                </>
              ) : null}
              <span aria-hidden="true" className="text-[#CBD5E1]">
                ·
              </span>
              <time
                dateTime={publishedDateTime}
                suppressHydrationWarning
                className="font-mono text-[11px] text-[#64748B] tabular-nums"
              >
                {relativeTime}
              </time>
            </div>

            <div className="mt-1 flex flex-wrap items-baseline gap-2.5">
              <h2 className="text-base font-semibold leading-snug tracking-tight text-[#0F172A] sm:text-[17px]">
                {onSelect ? (
                  <button
                    type="button"
                    onClick={() => onSelect(job)}
                    className="text-left transition-colors duration-150 hover:text-[#1D4ED8] focus:outline-none focus-visible:underline"
                  >
                    {job.title}
                  </button>
                ) : (
                  <a
                    href={`/jobs/${job.id}`}
                    className="transition-colors duration-150 hover:text-[#1D4ED8] focus:outline-none focus-visible:underline"
                  >
                    {job.title}
                  </a>
                )}
              </h2>

              <span className="inline-flex shrink-0 items-center rounded-md bg-[#F1F5F9] px-2 py-0.5 text-[11px] font-medium text-[#475569]">
                {formatRoleCategory(job.roleCategory)}
              </span>
            </div>

            {job.summary ? (
              <p className="mt-1.5 max-w-[74ch] line-clamp-2 text-sm leading-relaxed text-[#475569]">
                {job.summary}
              </p>
            ) : null}
          </div>
        </div>
      </div>

      <div className="mt-3.5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:pl-[54px]">
        <div className="flex flex-wrap items-center gap-1.5">
          {isSalaryDisclosed ? (
            <span className="inline-flex items-center rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#0F172A]">
              {salaryText}
            </span>
          ) : null}

          {metaLine.map((item) => (
            <span
              key={item}
              className="inline-flex items-center rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 font-mono text-[11px] text-[#475569]"
            >
              {item}
            </span>
          ))}

          {visibleTools.map((tool) => (
            <span
              key={tool}
              className="inline-flex items-center rounded-md border border-[#DBEAFE] bg-[#EFF6FF] px-2 py-0.5 font-mono text-[11px] font-medium text-[#1E40AF]"
            >
              {tool}
            </span>
          ))}

          {overflowCount > 0 ? (
            <span className="inline-flex items-center rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 font-mono text-[11px] text-[#64748B]">
              +{overflowCount}
            </span>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {onSelect ? (
            <button
              type="button"
              onClick={() => onSelect(job)}
              className="inline-flex h-8.5 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white px-3 text-xs font-medium text-[#0F172A] transition-[border-color,background-color,transform] duration-150 ease-out hover:border-[#CBD5E1] hover:bg-[#F8FAFC] active:scale-[0.98]"
            >
              Read Brief
            </button>
          ) : null}

          {applyHref ? (
            <a
              href={applyHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8.5 items-center justify-center gap-1 rounded-lg bg-[#1D4ED8] px-3.5 text-xs font-medium text-white transition-[background-color,transform] duration-150 ease-out hover:bg-[#1E40AF] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] focus-visible:ring-offset-2 active:scale-[0.98]"
            >
              Apply
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          ) : null}
        </div>
      </div>
    </article>
  );
}

export const JobCard = memo(JobCardBase);
