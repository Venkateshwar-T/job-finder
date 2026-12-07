"use client";

import { useEffect, useRef } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import type { PublicMeta } from "@/db/queries";
import type { RoleCategory } from "@/db/schema";
import {
  ROLE_CATEGORY_LABELS,
  ROLE_CATEGORY_ORDER,
  SORT_OPTIONS,
  type JobBoardFilters,
} from "./job-formatters";

export interface FilterBarProps {
  filters: JobBoardFilters;
  meta: PublicMeta;
  onSearchChange: (value: string) => void;
  onUpdateFilters: (patch: Partial<JobBoardFilters>) => void;
}

export function FilterBar({
  filters,
  meta,
  onSearchChange,
  onUpdateFilters,
}: FilterBarProps) {
  const searchInputRef = useRef<HTMLInputElement | null>(null);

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

  const activeRegionFacet = filters.region ? meta.regionCounts?.[filters.region] : undefined;
  const activeRoleTotal =
    filters.region === ""
      ? meta.totalActive
      : (activeRegionFacet?.totalActive ?? (filters.region === "india" ? meta.indiaCount : 0));
  const activeRoleCounts =
    filters.region === ""
      ? meta.roleCategories
      : (activeRegionFacet?.roleCategories ?? {});

  const visibleCategories: Array<{ key: RoleCategory | ""; label: string; count: number }> = [
    { key: "", label: "All Roles", count: activeRoleTotal },
    ...ROLE_CATEGORY_ORDER.filter(
      (cat) =>
        cat !== "other_creative" ||
        (activeRoleCounts[cat] ?? 0) > 0 ||
        filters.category === cat,
    ).map((cat) => ({
      key: cat,
      label: ROLE_CATEGORY_LABELS[cat],
      count: activeRoleCounts[cat] ?? 0,
    })),
  ];

  const regionOptions: Array<{
    value: JobBoardFilters["region"];
    label: string;
    count?: number;
  }> = [
    { value: "", label: "All Regions" },
    {
      value: "india",
      label: "India",
      count: meta.regionCounts?.india.totalActive ?? meta.indiaCount,
    },
    {
      value: "global_remote",
      label: "Global Remote",
      count: meta.regionCounts?.global_remote.totalActive,
    },
  ];

  return (
    <section
      aria-label="Search and filter jobs"
      className="sticky top-0 z-30 border-b border-[#E2E8F0] bg-white/95 backdrop-blur-md"
    >
      <div className="mx-auto max-w-5xl px-3 pt-2 sm:px-6 sm:pt-2.5 lg:px-8">
        <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-2">
          <div className="relative min-w-0 flex-1">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B] sm:left-3"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              type="search"
              value={filters.q}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder="Search roles, companies, or tools..."
              aria-label="Search roles, companies, locations, or tools"
              className="h-8.5 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] pl-8 pr-8 text-[13px] text-[#0F172A] placeholder:text-[#64748B] transition-[border-color,background-color] duration-150 ease-out focus:border-[#1D4ED8] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/15 sm:h-9 sm:pl-8.5 sm:pr-9 sm:text-sm"
            />
            {filters.q ? (
              <button
                type="button"
                onClick={() => onSearchChange("")}
                aria-label="Clear search query"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#64748B] transition-colors duration-150 hover:bg-[#E2E8F0]/60 hover:text-[#0F172A] sm:right-2"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : (
              <kbd
                aria-hidden="true"
                className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 rounded border border-[#E2E8F0] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#64748B] sm:inline-block"
              >
                /
              </kbd>
            )}
          </div>

          <div className="flex items-center justify-between gap-1.5 sm:shrink-0 sm:justify-start sm:gap-2">
            <div
              role="group"
              aria-label="Region filter"
              className="inline-flex h-8 min-w-0 flex-1 items-center overflow-x-auto rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 no-scrollbar sm:h-9 sm:flex-none"
            >
              {regionOptions.map((option) => {
                const isSelected = filters.region === option.value;
                return (
                  <button
                    key={option.value || "all"}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onUpdateFilters({ region: option.value })}
                    className={`inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 text-[11px] font-medium transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.98] sm:h-7.5 sm:px-2.5 sm:text-xs ${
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

            <div className="relative inline-flex shrink-0 items-center">
              <select
                aria-label="Sort roles"
                value={filters.sort}
                onChange={(event) =>
                  onUpdateFilters({ sort: event.target.value as JobBoardFilters["sort"] })
                }
                className="h-8 appearance-none rounded-lg border border-[#E2E8F0] bg-white pl-2.5 pr-7 text-[11px] font-medium text-[#0F172A] transition-colors duration-150 ease-out hover:border-[#CBD5E1] focus:border-[#1D4ED8] focus:outline-none sm:h-9 sm:pl-3 sm:pr-8 sm:text-xs"
              >
                {SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B] sm:right-2.5"
                aria-hidden="true"
              />
            </div>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Role categories"
          className="mt-1 -mb-px flex items-center gap-3 overflow-x-auto no-scrollbar sm:mt-1.5 sm:gap-3.5"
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
                className={`inline-flex shrink-0 items-center gap-1 border-b-2 py-1.5 text-[11px] font-medium transition-colors duration-150 ease-out sm:gap-1.5 sm:py-2 sm:text-xs ${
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
