"use client";

import { RotateCcw, Search, SlidersHorizontal, Sparkles, X } from "lucide-react";
import type { PublicMeta } from "@/db/queries";
import type { RoleCategory } from "@/db/schema";
import {
  EMPLOYMENT_TYPE_LABELS,
  EXPERIENCE_LEVEL_LABELS,
  POSTED_WITHIN_OPTIONS,
  ROLE_CATEGORY_LABELS,
  ROLE_CATEGORY_ORDER,
  SORT_OPTIONS,
  WORK_MODE_LABELS,
  hasActiveFilters,
  type JobBoardFilters,
} from "./job-formatters";

export interface FilterBarProps {
  filters: JobBoardFilters;
  meta: PublicMeta;
  onSearchChange: (value: string) => void;
  onUpdateFilters: (patch: Partial<JobBoardFilters>) => void;
  onResetFilters: () => void;
}

const SELECT_BASE_CLASS =
  "h-9 rounded-lg border border-[#E6E2DA] bg-white px-2.5 text-xs font-medium text-[#141413] transition-colors hover:border-[#CBC4B8] focus:border-[#B84A27] focus:outline-none";

export function FilterBar({
  filters,
  meta,
  onSearchChange,
  onUpdateFilters,
  onResetFilters,
}: FilterBarProps) {
  const filtersActive = hasActiveFilters(filters);

  const visibleCategories: Array<{ key: RoleCategory | ""; label: string; count: number }> = [
    { key: "", label: "All Roles", count: meta.totalActive },
    ...ROLE_CATEGORY_ORDER.filter(
      (cat) => cat !== "other_creative" || (meta.roleCategories[cat] ?? 0) > 0,
    ).map((cat) => ({
      key: cat,
      label: ROLE_CATEGORY_LABELS[cat],
      count: meta.roleCategories[cat] ?? 0,
    })),
  ];

  return (
    <section aria-label="Filter creative and AI jobs" className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#78746C]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={filters.q}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search role, company, or AI tool (e.g. Runway, Premiere, Kling)..."
            aria-label="Search roles, companies, or AI tools"
            className="h-11 w-full rounded-xl border border-[#E6E2DA] bg-white pl-10 pr-10 text-sm text-[#141413] placeholder:text-[#8A857C] transition-colors focus:border-[#B84A27] focus:outline-none focus:ring-2 focus:ring-[#B84A27]/15"
          />
          {filters.q ? (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              aria-label="Clear search query"
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-[#78746C] hover:bg-[#FAF9F6] hover:text-[#141413]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-pressed={filters.aiOnly}
            onClick={() =>
              onUpdateFilters(
                filters.aiOnly
                  ? { aiOnly: false }
                  : { aiOnly: true, hiddenAiOnly: false },
              )
            }
            className={`inline-flex h-11 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-medium transition-colors whitespace-nowrap ${
              filters.aiOnly
                ? "border-[#B84A27] bg-[#B84A27] text-white"
                : "border-[#E6E2DA] bg-white text-[#141413] hover:border-[#CBC4B8]"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            AI Skills Required
          </button>

          <button
            type="button"
            aria-pressed={filters.hiddenAiOnly}
            onClick={() =>
              onUpdateFilters(
                filters.hiddenAiOnly
                  ? { hiddenAiOnly: false }
                  : { hiddenAiOnly: true, aiOnly: false },
              )
            }
            className={`inline-flex h-11 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-medium transition-colors whitespace-nowrap ${
              filters.hiddenAiOnly
                ? "border-[#0F766E] bg-[#0F766E] text-white"
                : "border-[#0F766E]/30 bg-[#0F766E]/5 text-[#0F766E] hover:bg-[#0F766E]/10"
            }`}
          >
            <span>Hidden AI in Description</span>
            <span
              className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                filters.hiddenAiOnly
                  ? "bg-white/20 text-white"
                  : "bg-[#0F766E]/15 text-[#0F766E]"
              }`}
            >
              {meta.hiddenAiCount}
            </span>
          </button>
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Role categories"
        className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar"
      >
        {visibleCategories.map((tab) => {
          const isSelected = filters.category === tab.key;
          return (
            <button
              key={tab.key || "all"}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => onUpdateFilters({ category: tab.key })}
              className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${
                isSelected
                  ? "border-[#141413] bg-[#141413] text-[#FAF9F6]"
                  : "border-[#E6E2DA] bg-white text-[#5C5A55] hover:border-[#CBC4B8] hover:text-[#141413]"
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`font-mono text-[11px] ${
                  isSelected ? "text-[#FAF9F6]/80" : "text-[#8A857C]"
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#E6E2DA] bg-white/80 p-3">
        <span className="mr-1 inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-[#78746C]">
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          Refine
        </span>

        <select
          aria-label="Work mode"
          value={filters.workMode}
          onChange={(event) =>
            onUpdateFilters({ workMode: event.target.value as JobBoardFilters["workMode"] })
          }
          className={SELECT_BASE_CLASS}
        >
          <option value="">All Work Modes</option>
          {(["remote", "hybrid", "onsite"] as const).map((mode) => (
            <option key={mode} value={mode}>
              {WORK_MODE_LABELS[mode]}
            </option>
          ))}
        </select>

        <select
          aria-label="Employment type"
          value={filters.employmentType}
          onChange={(event) =>
            onUpdateFilters({
              employmentType: event.target.value as JobBoardFilters["employmentType"],
            })
          }
          className={SELECT_BASE_CLASS}
        >
          <option value="">All Types</option>
          {(["full_time", "part_time", "contract", "freelance"] as const).map((type) => (
            <option key={type} value={type}>
              {EMPLOYMENT_TYPE_LABELS[type]}
            </option>
          ))}
        </select>

        <select
          aria-label="Experience level"
          value={filters.experienceLevel}
          onChange={(event) =>
            onUpdateFilters({
              experienceLevel: event.target.value as JobBoardFilters["experienceLevel"],
            })
          }
          className={SELECT_BASE_CLASS}
        >
          <option value="">All Levels</option>
          {(["entry", "mid", "senior", "lead"] as const).map((level) => (
            <option key={level} value={level}>
              {EXPERIENCE_LEVEL_LABELS[level]}
            </option>
          ))}
        </select>

        <select
          aria-label="AI tool"
          value={filters.aiTool}
          onChange={(event) => onUpdateFilters({ aiTool: event.target.value })}
          className={SELECT_BASE_CLASS}
        >
          <option value="">All AI Tools</option>
          {filters.aiTool &&
          !meta.topAiTools.some((tool) => tool.value === filters.aiTool) ? (
            <option value={filters.aiTool}>{filters.aiTool}</option>
          ) : null}
          {meta.topAiTools.map((tool) => (
            <option key={tool.value} value={tool.value}>
              {tool.value} ({tool.count})
            </option>
          ))}
        </select>

        <select
          aria-label="Posted timeframe"
          value={filters.postedWithin}
          onChange={(event) =>
            onUpdateFilters({
              postedWithin: event.target.value as JobBoardFilters["postedWithin"],
            })
          }
          className={SELECT_BASE_CLASS}
        >
          {POSTED_WITHIN_OPTIONS.map((option) => (
            <option key={option.value || "any"} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>

        <button
          type="button"
          aria-pressed={filters.hasSalary}
          onClick={() => onUpdateFilters({ hasSalary: !filters.hasSalary })}
          className={`h-9 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
            filters.hasSalary
              ? "border-[#141413] bg-[#141413] text-white"
              : "border-[#E6E2DA] bg-white text-[#5C5A55] hover:border-[#CBC4B8] hover:text-[#141413]"
          }`}
        >
          Salary Disclosed
        </button>

        <div className="ml-auto flex items-center gap-2">
          <select
            aria-label="Sort roles"
            value={filters.sort}
            onChange={(event) =>
              onUpdateFilters({ sort: event.target.value as JobBoardFilters["sort"] })
            }
            className={SELECT_BASE_CLASS}
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                Sort: {option.label}
              </option>
            ))}
          </select>

          {filtersActive ? (
            <button
              type="button"
              onClick={onResetFilters}
              className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#E6E2DA] bg-[#FAF9F6] px-2.5 text-xs font-medium text-[#5C5A55] transition-colors hover:border-[#CBC4B8] hover:text-[#141413]"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}
