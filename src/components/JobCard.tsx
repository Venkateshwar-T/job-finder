import { ArrowUpRight, MapPin, Sparkles } from "lucide-react";
import {
  formatAiMentionLabel,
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
  isSelected?: boolean;
}

export function JobCard({ job, onSelect, isSelected = false }: JobCardProps) {
  const salaryText = formatSalary(job.salary);
  const isSalaryDisclosed = job.salary !== null && (job.salary.min !== null || job.salary.max !== null);
  const publishedSource = job.postedAt ?? job.firstSeenAt;
  const publishedDateTime =
    publishedSource instanceof Date
      ? publishedSource.toISOString()
      : String(publishedSource);
  const relativeTime = formatRelativeTime(job.postedAt, job.firstSeenAt);
  const { visible: visibleTools, overflowCount } = partitionAiTools(job.aiTools, 4);
  const aiBadgeLabel = formatAiMentionLabel(job.aiMentionSource);
  const applyHref = getSafeExternalUrl(job.applyUrl);
  const logoHref = getSafeExternalUrl(job.companyLogoUrl);

  const secondaryMetadata: string[] = [
    formatWorkMode(job.workMode),
    formatEmploymentType(job.employmentType),
  ];
  if (job.experienceLevel !== "unknown") {
    secondaryMetadata.push(formatExperienceLevel(job.experienceLevel));
  }

  return (
    <article
      className={`group relative rounded-xl border bg-white p-5 transition-all duration-150 sm:p-6 ${
        isSelected
          ? "border-[#B84A27] ring-1 ring-[#B84A27]/30 shadow-[0_10px_30px_-14px_rgba(184,74,39,0.22)]"
          : "border-[#E6E2DA] hover:border-[#CBC4B8] hover:shadow-[0_10px_28px_-16px_rgba(20,20,19,0.16)]"
      }`}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-1 items-start gap-3.5">
          {logoHref ? (
            <img
              src={logoHref}
              alt={`${job.companyName} logo`}
              className="h-11 w-11 shrink-0 rounded-lg border border-[#E6E2DA] bg-[#FAF9F6] object-contain p-1"
              loading="lazy"
            />
          ) : (
            <div
              aria-hidden="true"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[#E6E2DA] bg-[#FAF9F6] font-mono text-xs font-semibold tracking-wider text-[#141413]"
            >
              {getCompanyInitials(job.companyName)}
            </div>
          )}

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#5C5A55]">
              <span className="font-medium text-[#141413]">{job.companyName}</span>
              <span aria-hidden="true" className="text-[#D4CEC3]">
                /
              </span>
              <span>{formatRoleCategory(job.roleCategory)}</span>
              {job.location ? (
                <>
                  <span aria-hidden="true" className="text-[#D4CEC3]">
                    /
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3 w-3 shrink-0 text-[#8A857C]" aria-hidden="true" />
                    <span className="truncate max-w-[220px]">{job.location}</span>
                  </span>
                </>
              ) : null}
            </div>

            <h2 className="mt-1.5 text-lg font-semibold leading-snug tracking-tight text-[#141413]">
              {onSelect ? (
                <button
                  type="button"
                  onClick={() => onSelect(job)}
                  className="text-left transition-colors hover:text-[#B84A27] focus:outline-none focus-visible:underline"
                >
                  {job.title}
                </button>
              ) : (
                <a
                  href={`/jobs/${job.id}`}
                  className="transition-colors hover:text-[#B84A27] focus:outline-none focus-visible:underline"
                >
                  {job.title}
                </a>
              )}
            </h2>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-col sm:items-end">
          <time
            dateTime={publishedDateTime}
            className="font-mono text-xs text-[#5C5A55]"
          >
            {relativeTime}
          </time>

          {aiBadgeLabel ? (
            <span
              className={
                job.aiMentionSource === "description_only"
                  ? "inline-flex items-center gap-1 rounded-full border border-[#0F766E]/30 bg-[#0F766E]/10 px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#0F766E]"
                  : "inline-flex items-center gap-1 rounded-full border border-[#B84A27]/25 bg-[#B84A27]/10 px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#B84A27]"
              }
            >
              <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
              {aiBadgeLabel}
            </span>
          ) : null}
        </div>
      </div>

      {job.summary ? (
        <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-[#5C5A55]">
          {job.summary}
        </p>
      ) : null}

      <div className="mt-4 flex flex-col gap-3 border-t border-[#F1EDE5] pt-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-xs ${
              isSalaryDisclosed
                ? "border-[#141413]/15 bg-[#FAF9F6] font-medium text-[#141413]"
                : "border-[#E6E2DA] bg-transparent text-[#78746C]"
            }`}
          >
            {salaryText}
          </span>

          {secondaryMetadata.map((item) => (
            <span
              key={item}
              className="inline-flex items-center rounded-md border border-[#E6E2DA] bg-[#FAF9F6] px-2 py-0.5 font-mono text-[11px] text-[#5C5A55]"
            >
              {item}
            </span>
          ))}

          {visibleTools.map((tool) => (
            <span
              key={tool}
              className="inline-flex items-center rounded-md border border-[#E2DDD2] bg-[#F5F2EB] px-2 py-0.5 font-mono text-[11px] font-medium text-[#2A2926]"
            >
              {tool}
            </span>
          ))}

          {overflowCount > 0 ? (
            <span className="inline-flex items-center rounded-md border border-[#E6E2DA] bg-[#FAF9F6] px-2 py-0.5 font-mono text-[11px] text-[#5C5A55]">
              +{overflowCount}
            </span>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {onSelect ? (
            <button
              type="button"
              onClick={() => onSelect(job)}
              className="inline-flex items-center justify-center rounded-lg border border-[#E6E2DA] bg-white px-3 py-2 text-xs font-medium text-[#141413] transition-colors hover:border-[#141413]/30 hover:bg-[#FAF9F6]"
            >
              Read Brief
            </button>
          ) : null}

          {applyHref ? (
            <a
              href={applyHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#B84A27] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#9D3C1D] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#B84A27] focus-visible:ring-offset-2"
            >
              Apply on Company Site
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          ) : null}
        </div>
      </div>
    </article>
  );
}
