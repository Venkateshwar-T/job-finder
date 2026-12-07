import { MapPin } from "lucide-react";
import {
  formatEmploymentType,
  formatExperienceLevel,
  formatRoleCategory,
  formatSalary,
  formatWorkMode,
  type PublicJobCardData,
} from "./job-formatters";

export interface JobDetailMetadataProps {
  job: PublicJobCardData;
  badgeBgClass?: string;
}

export function JobDetailMetadata({
  job,
  badgeBgClass = "bg-white",
}: JobDetailMetadataProps) {
  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
        <span
          className={`rounded-md border border-[#CBD5E1] ${badgeBgClass} px-2 py-0.5 font-mono text-[11px] font-semibold text-[#0F172A] sm:px-2.5 sm:py-1 sm:text-xs`}
        >
          {formatSalary(job.salary)}
        </span>

        <span
          className={`rounded-md border border-[#E2E8F0] ${badgeBgClass} px-2 py-0.5 font-mono text-[11px] text-[#475569] sm:px-2.5 sm:py-1 sm:text-xs`}
        >
          {formatRoleCategory(job.roleCategory)}
        </span>

        <span
          className={`rounded-md border border-[#E2E8F0] ${badgeBgClass} px-2 py-0.5 font-mono text-[11px] text-[#475569] sm:px-2.5 sm:py-1 sm:text-xs`}
        >
          {formatWorkMode(job.workMode)}
        </span>

        <span
          className={`rounded-md border border-[#E2E8F0] ${badgeBgClass} px-2 py-0.5 font-mono text-[11px] text-[#475569] sm:px-2.5 sm:py-1 sm:text-xs`}
        >
          {formatEmploymentType(job.employmentType)}
        </span>

        {job.experienceLevel !== "unknown" ? (
          <span
            className={`rounded-md border border-[#E2E8F0] ${badgeBgClass} px-2 py-0.5 font-mono text-[11px] text-[#475569] sm:px-2.5 sm:py-1 sm:text-xs`}
          >
            {formatExperienceLevel(job.experienceLevel)}
          </span>
        ) : null}

        {job.location ? (
          <span
            className={`inline-flex max-w-full items-center gap-1 rounded-md border border-[#E2E8F0] ${badgeBgClass} px-2 py-0.5 font-mono text-[11px] text-[#475569] sm:px-2.5 sm:py-1 sm:text-xs`}
          >
            <MapPin className="h-3 w-3 shrink-0 text-[#64748B]" aria-hidden="true" />
            <span className="truncate">{job.location}</span>
          </span>
        ) : null}
      </div>

      {job.aiTools.length > 0 ? (
        <section>
          <h3 className="font-mono text-[11px] font-semibold uppercase tracking-widest text-[#64748B]">
            Tools &amp; Stack
          </h3>
          <div className="mt-2 flex flex-wrap gap-1.5 sm:mt-2.5">
            {job.aiTools.map((tool) => (
              <span
                key={tool}
                className="rounded-md border border-[#DBEAFE] bg-[#EFF6FF] px-2 py-0.5 font-mono text-[11px] font-medium text-[#1E40AF] sm:px-2.5 sm:py-1 sm:text-xs"
              >
                {tool}
              </span>
            ))}
          </div>
        </section>
      ) : null}

      {job.requirements.length > 0 ? (
        <section>
          <h3 className="font-mono text-[11px] font-semibold uppercase tracking-widest text-[#64748B]">
            Key Requirements
          </h3>
          <ul
            className={`mt-2 space-y-2 rounded-xl border border-[#E2E8F0] ${badgeBgClass} p-3.5 text-[13px] text-[#334155] sm:mt-2.5 sm:p-4 sm:text-sm`}
          >
            {job.requirements.map((req, index) => (
              <li key={`${index}-${req.slice(0, 24)}`} className="flex items-start gap-2.5">
                <span
                  aria-hidden="true"
                  className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#1D4ED8]"
                />
                <span className="leading-relaxed">{req}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
