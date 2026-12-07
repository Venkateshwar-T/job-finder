"use client";

import { useEffect, useRef, useState } from "react";
import { RotateCcw, Search, SlidersHorizontal, X } from "lucide-react";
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
  countSecondaryFilters,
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
  "h-9 rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-xs font-medium text-[#0F172A] transition-colors duration-150 ease-out hover:border-[#CBD5E1] focus:border-[#1D4ED8] focus:outline-none";

export function FilterBar({
  filters,
  meta,
  onSearchChange,
  onUpdateFilters,
  onResetFilters,
}: FilterBarProps) {
  const secondaryCount = countSecondaryFilters(filters);
  const [showMoreFilters, setShowMoreFilters] = useState(secondaryCount > 0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const filtersActive = hasActiveFilters(filters);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName?.toLowerCase();
      if (
        tagName === "input" ||
        tagName === "textarea" ||
        tagName === "select" ||
        target?.isContentEditable
      ) {
        return;
      }
      event.preventDefault();
      searchInputRef.current?.focus();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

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

  const regionOptions: Array<{
    value: JobBoardFilters["region"];
    label: string;
    count?: number;
  }> = [
    { value: "", label: "All Regions" },
    { value: "india", label: "India", count: meta.indiaCount },
    { value: "global_remote", label: "Global Remote" },
  ];

  return (
    <section
      aria-label="Search and filter jobs"
      className="sticky top-0 z-30 border-b border-[#E2E8F0] bg-white/95 backdrop-blur-md"
    >
      <div className="mx-auto max-w-5xl px-4 pt-3 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-2.5 md:flex-row md:items-center">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              type="search"
              value={filters.q}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder="Search video editor, reels, Runway, CapCut, Mumbai..."
              aria-label="Search roles, companies, locations, or tools"
              className="h-10 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] pl-9 pr-12 text-sm text-[#0F172A] placeholder:text-[#64748B] transition-[border-color,background-color] duration-150 ease-out focus:border-[#1D4ED8] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/15"
            />
            {filters.q ? (
              <button
                type="button"
                onClick={() => onSearchChange("")}
                aria-label="Clear search query"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#64748B] transition-colors duration-150 hover:bg-[#E2E8F0]/60 hover:text-[#0F172A]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : (
              <kbd
                aria-hidden="true"
                className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-[#E2E8F0] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#64748B] sm:inline-block"
              >
                /
              </kbd>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Region filter"
              className="inline-flex h-10 items-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5"
            >
              {regionOptions.map((option) => {
                const isSelected = filters.region === option.value;
                return (
                  <button
                    key={option.value || "all"}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onUpdateFilters({ region: option.value })}
                    className={`inline-flex h-8.5 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.98] ${
                      isSelected
                        ? "bg-[#0F172A] text-white shadow-xs"
                        : "text-[#475569] hover:text-[#0F172A]"
                    }`}
                  >
                    <span>{option.label}</span>
                    {option.count !== undefined ? (
                      <span
                        className={`font-mono text-[10px] tabular-nums ${
                          isSelected ? "text-white/80" : "text-[#64748B]"
                        }`}
                      >
                        {option.count}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            <select
              aria-label="Sort roles"
              value={filters.sort}
              onChange={(event) =>
                onUpdateFilters({ sort: event.target.value as JobBoardFilters["sort"] })
              }
              className={`${SELECT_BASE_CLASS} h-10`}
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              aria-expanded={showMoreFilters}
              onClick={() => setShowMoreFilters((prev) => !prev)}
              className={`inline-flex h-10 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-[border-color,background-color,color,transform] duration-150 ease-out active:scale-[0.98] ${
                showMoreFilters || secondaryCount > 0
                  ? "border-[#1D4ED8]/40 bg-[#EFF6FF] text-[#1D4ED8]"
                  : "border-[#E2E8F0] bg-white text-[#475569] hover:border-[#CBD5E1] hover:text-[#0F172A]"
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Filters</span>
              {secondaryCount > 0 ? (
                <span className="rounded-full bg-[#1D4ED8] px-1.5 py-0.5 font-mono text-[10px] leading-none text-white tabular-nums">
                  {secondaryCount}
                </span>
              ) : null}
            </button>

            {filtersActive ? (
              <button
                type="button"
                onClick={onResetFilters}
                aria-label="Reset all filters"
                className="inline-flex h-10 items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-xs font-medium text-[#475569] transition-[border-color,color,transform] duration-150 ease-out hover:border-[#CBD5E1] hover:text-[#0F172A] active:scale-[0.98]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Reset</span>
              </button>
            ) : null}
          </div>
        </div>

        {showMoreFilters ? (
          <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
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
              <option value="">All Job Types</option>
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
              aria-label="Tools & Stack"
              value={filters.aiTool}
              onChange={(event) => onUpdateFilters({ aiTool: event.target.value })}
              className={SELECT_BASE_CLASS}
            >
              <option value="">All Tools</option>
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
              className={`h-9 rounded-lg border px-2.5 text-xs font-medium transition-[background-color,border-color,color,transform] duration-150 ease-out active:scale-[0.98] ${
                filters.hasSalary
                  ? "border-[#1D4ED8] bg-[#1D4ED8] text-white"
                  : "border-[#E2E8F0] bg-white text-[#475569] hover:border-[#CBD5E1] hover:text-[#0F172A]"
              }`}
            >
              Salary Disclosed
            </button>
          </div>
        ) : null}

        <div
          role="tablist"
          aria-label="Role categories"
          className="mt-2 -mb-px flex items-center gap-5 overflow-x-auto no-scrollbar"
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
                className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 py-2.5 text-xs font-medium transition-colors duration-150 ease-out ${
                  isSelected
                    ? "border-[#1D4ED8] text-[#0F172A]"
                    : "border-transparent text-[#64748B] hover:text-[#0F172A]"
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                    isSelected
                      ? "bg-[#EFF6FF] text-[#1D4ED8]"
                      : "bg-[#F1F5F9] text-[#64748B]"
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
