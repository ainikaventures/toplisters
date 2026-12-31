import { industryBySlug } from "@/lib/companies/industries";
import type { $Enums } from "@/lib/generated/prisma/client";
import type { JobFilters, JobSort, VisaSponsorFilter } from "./query";

export type ListParams = Record<string, string | string[] | undefined>;

const WORK_MODE_VALUES = new Set<$Enums.WorkMode>([
  "remote",
  "hybrid",
  "onsite",
  "unknown",
]);
const JOB_TYPE_VALUES = new Set<$Enums.JobType>([
  "full_time",
  "part_time",
  "contract",
  "temp",
  "internship",
]);
const COLLAR_VALUES = new Set<$Enums.CollarType>([
  "blue",
  "white",
  "grey",
  "unknown",
]);
const VISA_VALUES = new Set<VisaSponsorFilter>(["offered", "conditional", "not_offered", "unknown"]);

function pickEnum<T extends string>(
  value: string | string[] | undefined,
  allowed: Set<T>,
): T | null {
  const v = Array.isArray(value) ? value[0] : value;
  return v && allowed.has(v as T) ? (v as T) : null;
}

function pickString(value: string | string[] | undefined): string | null {
  const v = Array.isArray(value) ? value[0] : value;
  return v && v.trim() ? v.trim() : null;
}

function pickInt(value: string | string[] | undefined): number | null {
  const v = Array.isArray(value) ? value[0] : value;
  if (!v) return null;
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

const SORT_VALUES = new Set<JobSort>(["newest", "pay", "company"]);

/** Filters, sort and page from a job list's address. */
export function readListParams(params: ListParams) {
  const filters: JobFilters = {
    q: pickString(params.q),
    country: pickString(params.country),
    cities: null,
    category: pickString(params.category),
    industry: industryBySlug(pickString(params.industry))?.slug ?? null,
    workMode: pickEnum<$Enums.WorkMode>(params.workMode, WORK_MODE_VALUES),
    jobType: pickEnum<$Enums.JobType>(params.jobType, JOB_TYPE_VALUES),
    collarType: pickEnum<$Enums.CollarType>(params.collarType, COLLAR_VALUES),
    salaryMin: pickInt(params.salaryMin),
    salaryMax: pickInt(params.salaryMax),
    visaSponsor: pickEnum<VisaSponsorFilter>(params.visaSponsor, VISA_VALUES),
  };
  // Plain values only, so page links stay clean.
  const cleanParams: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) if (typeof v === "string" && v.trim()) cleanParams[k] = v;
  return {
    filters,
    page: Math.max(1, pickInt(params.page) ?? 1),
    sort: pickEnum<JobSort>(params.sort, SORT_VALUES) ?? ("newest" as const),
    cleanParams,
  };
}
