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
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`rounded-md border border-[#E2E8F0] ${badgeBgClass} px-2.5 py-1 font-mono text-xs font-semibold text-[#0F172A]`}
        >
          {formatSalary(job.salary)}
        </span>

        <span
          className={`rounded-md border border-[#E2E8F0] ${badgeBgClass} px-2.5 py-1 font-mono text-xs text-[#475569]`}
        >
          {formatRoleCategory(job.roleCategory)}
        </span>

        <span
          className={`rounded-md border border-[#E2E8F0] ${badgeBgClass} px-2.5 py-1 font-mono text-xs text-[#475569]`}
        >
          {formatWorkMode(job.workMode)}
        </span>

        <span
          className={`rounded-md border border-[#E2E8F0] ${badgeBgClass} px-2.5 py-1 font-mono text-xs text-[#475569]`}
        >
          {formatEmploymentType(job.employmentType)}
        </span>

        {job.experienceLevel !== "unknown" ? (
          <span
            className={`rounded-md border border-[#E2E8F0] ${badgeBgClass} px-2.5 py-1 font-mono text-xs text-[#475569]`}
          >
            {formatExperienceLevel(job.experienceLevel)}
          </span>
        ) : null}

        {job.location ? (
          <span
            className={`inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] ${badgeBgClass} px-2.5 py-1 font-mono text-xs text-[#475569]`}
          >
            <MapPin className="h-3 w-3 text-[#64748B]" aria-hidden="true" />
            {job.location}
          </span>
        ) : null}
      </div>

      {job.aiTools.length > 0 ? (
        <section>
          <h3 className="font-mono text-[11px] font-semibold uppercase tracking-widest text-[#64748B]">
            Tools &amp; Stack
          </h3>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {job.aiTools.map((tool) => (
              <span
                key={tool}
                className="rounded-md border border-[#DBEAFE] bg-[#EFF6FF] px-2.5 py-1 font-mono text-xs font-medium text-[#1E40AF]"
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
            className={`mt-2.5 space-y-2 rounded-xl border border-[#E2E8F0] ${badgeBgClass} p-4 text-sm text-[#334155]`}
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
