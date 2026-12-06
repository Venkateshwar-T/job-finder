import { MapPin, Sparkles } from "lucide-react";
import {
  formatAiMentionLabel,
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
  const aiBadge = formatAiMentionLabel(job.aiMentionSource);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        {aiBadge ? (
          <span
            className={
              job.aiMentionSource === "description_only"
                ? "inline-flex items-center gap-1.5 rounded-full border border-[#0F766E]/30 bg-[#0F766E]/10 px-3 py-1 font-mono text-xs font-medium text-[#0F766E]"
                : "inline-flex items-center gap-1.5 rounded-full border border-[#B84A27]/25 bg-[#B84A27]/10 px-3 py-1 font-mono text-xs font-medium text-[#B84A27]"
            }
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            {aiBadge}
          </span>
        ) : null}

        <span
          className={`rounded-md border border-[#E6E2DA] ${badgeBgClass} px-2.5 py-1 font-mono text-xs font-medium text-[#141413]`}
        >
          {formatSalary(job.salary)}
        </span>

        <span
          className={`rounded-md border border-[#E6E2DA] ${badgeBgClass} px-2.5 py-1 font-mono text-xs text-[#5C5A55]`}
        >
          {formatRoleCategory(job.roleCategory)}
        </span>

        <span
          className={`rounded-md border border-[#E6E2DA] ${badgeBgClass} px-2.5 py-1 font-mono text-xs text-[#5C5A55]`}
        >
          {formatWorkMode(job.workMode)}
        </span>

        <span
          className={`rounded-md border border-[#E6E2DA] ${badgeBgClass} px-2.5 py-1 font-mono text-xs text-[#5C5A55]`}
        >
          {formatEmploymentType(job.employmentType)}
        </span>

        {job.experienceLevel !== "unknown" ? (
          <span
            className={`rounded-md border border-[#E6E2DA] ${badgeBgClass} px-2.5 py-1 font-mono text-xs text-[#5C5A55]`}
          >
            {formatExperienceLevel(job.experienceLevel)}
          </span>
        ) : null}

        {job.location ? (
          <span
            className={`inline-flex items-center gap-1 rounded-md border border-[#E6E2DA] ${badgeBgClass} px-2.5 py-1 font-mono text-xs text-[#5C5A55]`}
          >
            <MapPin className="h-3 w-3 text-[#8A857C]" aria-hidden="true" />
            {job.location}
          </span>
        ) : null}
      </div>

      {job.aiMentionSource === "description_only" ? (
        <div className="rounded-xl border border-[#0F766E]/25 bg-[#0F766E]/5 p-4">
          <p className="font-mono text-xs font-semibold uppercase tracking-wider text-[#0F766E]">
            Hidden AI Workflow Detected
          </p>
          <p className="mt-1 text-sm leading-relaxed text-[#1E3A37]">
            This listing does not mention AI in its headline title, but the role brief
            specifies hands-on AI creative tools or generative workflows in the
            description.
          </p>
        </div>
      ) : null}

      {job.aiTools.length > 0 ? (
        <section>
          <h3 className="font-mono text-[11px] font-semibold uppercase tracking-widest text-[#78746C]">
            AI Tools &amp; Stack
          </h3>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {job.aiTools.map((tool) => (
              <span
                key={tool}
                className="rounded-md border border-[#E2DDD2] bg-[#F5F2EB] px-2.5 py-1 font-mono text-xs font-medium text-[#141413]"
              >
                {tool}
              </span>
            ))}
          </div>
        </section>
      ) : null}

      {job.requirements.length > 0 ? (
        <section>
          <h3 className="font-mono text-[11px] font-semibold uppercase tracking-widest text-[#78746C]">
            Key Requirements
          </h3>
          <ul
            className={`mt-2.5 space-y-2 rounded-xl border border-[#E6E2DA] ${badgeBgClass} p-4 text-sm text-[#2A2926]`}
          >
            {job.requirements.map((req, index) => (
              <li key={`${index}-${req.slice(0, 24)}`} className="flex items-start gap-2.5">
                <span
                  aria-hidden="true"
                  className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#B84A27]"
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
