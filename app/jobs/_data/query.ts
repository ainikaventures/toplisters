import "server-only";
import { unstable_cache } from "next/cache";
import { annualUsd, filterCurrency } from "@/lib/salary";
import { prisma } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";
import type { $Enums } from "@/lib/generated/prisma/client";
import { countListed, listJobs, NEWEST } from "@/lib/jobs/listing";
import type { ListedJob } from "@/lib/jobs/repeats";

export const PAGE_SIZE = 24;

export type VisaSponsorFilter = "offered" | "conditional" | "not_offered" | "unknown";

export interface JobFilters {
  q: string | null;
  country: string | null;
  /** Every spelling of one city (city pages). */
  cities?: string[] | null;
  category: string | null;
  /** Jobs at companies in this industry (slug, lib/companies/industries.ts). */
  industry: string | null;
  workMode: $Enums.WorkMode | null;
  jobType: $Enums.JobType | null;
  collarType: $Enums.CollarType | null;
  salaryMin: number | null;
  salaryMax: number | null;
  visaSponsor: VisaSponsorFilter | null;
}

export type JobSort = "newest" | "pay" | "company";

/** "Offered" needs the advert's own sentence; a licence alone never counts. */
function visaWhere(v: VisaSponsorFilter): Prisma.JobWhereInput {
  if (v === "offered") return { visaSponsorship: true, visaEvidence: { not: null } };
  if (v === "conditional") return { visaConditional: true };
  if (v === "not_offered") return { visaSponsorship: false };
  return { visaSponsorship: null, visaConditional: false };
}

/**
 * Salary filters are typed as yearly pay in the selected country's currency
 * (USD when no country is picked) and compared with each job's yearly
 * equivalent. Jobs whose pay period is unknown have none, so they drop out.
 */
function salaryBoundsUsd(filters: JobFilters): { min: number | null; max: number | null } {
  const currency = filterCurrency(filters.country);
  return {
    min: annualUsd(filters.salaryMin || null, currency, "yearly"),
    max: annualUsd(filters.salaryMax || null, currency, "yearly"),
  };
}

function salaryWhere(filters: JobFilters): Prisma.JobWhereInput {
  const { min, max } = salaryBoundsUsd(filters);
  return {
    ...(min != null ? { salaryAnnualUsdMin: { gte: min } } : {}),
    ...(max != null ? { salaryAnnualUsdMax: { lte: max } } : {}),
  };
}

export interface JobListResult {
  jobs: ListedJob[];
  total: number;
}

/**
 * The filters as one parameterised SQL condition. Enum columns are cast to
 * text for the comparison.
 */
function listFilters(filters: JobFilters): Prisma.Sql {
  const clauses: Prisma.Sql[] = [Prisma.sql`is_active = true`];
  if (filters.q)
    clauses.push(Prisma.sql`search_vector @@ plainto_tsquery('english', ${filters.q})`);
  if (filters.country)
    clauses.push(Prisma.sql`country_code = ${filters.country}`);
  if (filters.cities)
    clauses.push(Prisma.sql`city = ANY(${filters.cities})`);
  if (filters.category)
    clauses.push(Prisma.sql`category = ${filters.category}`);
  if (filters.industry)
    clauses.push(Prisma.sql`company_name = ANY(ARRAY(SELECT unnest(company_names) FROM companies WHERE industry = ${filters.industry}))`);
  if (filters.workMode)
    clauses.push(Prisma.sql`work_mode::text = ${filters.workMode}`);
  if (filters.jobType)
    clauses.push(Prisma.sql`job_type::text = ${filters.jobType}`);
  if (filters.collarType)
    clauses.push(Prisma.sql`collar_type::text = ${filters.collarType}`);
  const salary = salaryBoundsUsd(filters);
  if (salary.min != null)
    clauses.push(Prisma.sql`pay_annual_usd_min >= ${salary.min}`);
  if (salary.max != null)
    clauses.push(Prisma.sql`pay_annual_usd_max <= ${salary.max}`);
  if (filters.visaSponsor === "offered")
    clauses.push(Prisma.sql`visa_sponsorship = true AND visa_evidence IS NOT NULL`);
  if (filters.visaSponsor === "conditional")
    clauses.push(Prisma.sql`visa_conditional = true`);
  if (filters.visaSponsor === "not_offered")
    clauses.push(Prisma.sql`visa_sponsorship = false`);
  if (filters.visaSponsor === "unknown")
    clauses.push(Prisma.sql`visa_sponsorship IS NULL AND visa_conditional = false`);
  return Prisma.join(clauses, " AND ");
}

/** Jobs that don't state their pay come last when sorting by pay. */
const ORDER: Record<Exclude<JobSort, "newest">, Prisma.Sql> = {
  pay: Prisma.sql`pay_annual_usd_max DESC NULLS LAST, posted_date DESC, id`,
  company: Prisma.sql`company_name, posted_date DESC, id`,
};

function orderBy(q: string | null, sort: JobSort): Prisma.Sql {
  if (sort !== "newest") return ORDER[sort];
  return q ? Prisma.sql`ts_rank(search_vector, plainto_tsquery('english', ${q})) DESC, ${NEWEST}` : NEWEST;
}

/** Counting each repeated job once reads every matching row, so totals are kept
 *  for five minutes. Searches and pay ranges vary too much to be worth keeping. */
function countJobs(filters: JobFilters, where: Prisma.Sql): Promise<number> {
  if (filters.q || filters.salaryMin || filters.salaryMax) return countListed(where);
  return unstable_cache(() => countListed(where), ["job-total", JSON.stringify(filters)], { revalidate: 300 })();
}

/** One card per repeated job; a search ranks by relevance, then recency. */
export async function fetchJobs(
  filters: JobFilters,
  page: number,
  sort: JobSort = "newest",
  options: { maxPerCompany?: number } = {},
): Promise<JobListResult> {
  const where = listFilters(filters);
  const [total, jobs] = await Promise.all([
    countJobs(filters, where),
    listJobs({
      filters: where,
      order: orderBy(filters.q, sort),
      take: PAGE_SIZE,
      skip: (page - 1) * PAGE_SIZE,
      maxPerCompany: options.maxPerCompany,
    }),
  ]);
  return { jobs, total };
}

export interface JobsFacets {
  countries: { value: string; count: number }[];
  categories: { value: string; count: number }[];
}

/**
 * Filter-aware facet counts.
 *
 * The dropdown counts are computed under the *current* filter context
 * MINUS the dropdown's own dimension. So picking country=DE narrows the
 * category counts to "categories within DE" — design (0), engineering
 * (35), etc. — instead of the global counts. Without this, users could
 * pick (Germany, design) where each individually had a non-zero count
 * and land on an empty result page (0 jobs in that intersection).
 *
 * Excluding the facet's own dimension is the standard faceted-search
 * trick: if we filtered country counts BY country=DE, we'd only ever
 * see Germany in the country dropdown — the user could never widen
 * their selection. Instead we narrow by every OTHER active filter,
 * so the country dropdown shows alternatives at their would-be counts.
 *
 * `q` (free-text search) is *not* applied here — facet counts are about
 * dimensional structure of the catalogue, not the search-result
 * narrowing. Adding FTS to facets would require raw SQL with
 * tsvector + groupBy on the same query, which Prisma doesn't support;
 * skipping for now.
 */
export function fetchFacets(filters: JobFilters): Promise<JobsFacets> {
  // Kept like the totals: after a big import these counts can take seconds.
  if (filters.salaryMin || filters.salaryMax) return countFacets(filters);
  const key = JSON.stringify({ ...filters, q: null, industry: null });
  return unstable_cache(() => countFacets(filters), ["job-facets", key], { revalidate: 300 })();
}

async function countFacets(filters: JobFilters): Promise<JobsFacets> {
  // Common base: every filter EXCEPT country and category. Each facet
  // query then layers on the OTHER dimension's filter as appropriate.
  const base: Prisma.JobWhereInput = { isActive: true };
  if (filters.cities) base.city = { in: filters.cities };
  if (filters.workMode) base.workMode = filters.workMode;
  if (filters.jobType) base.jobType = filters.jobType;
  if (filters.collarType) base.collarType = filters.collarType;
  Object.assign(base, salaryWhere(filters));
  if (filters.visaSponsor) Object.assign(base, visaWhere(filters.visaSponsor));

  const whereForCountries: Prisma.JobWhereInput = {
    ...base,
    ...(filters.category ? { category: filters.category } : {}),
  };
  const whereForCategories: Prisma.JobWhereInput = {
    ...base,
    ...(filters.country ? { countryCode: filters.country } : {}),
  };

  const [countries, categories] = await Promise.all([
    prisma.job.groupBy({
      by: ["countryCode"],
      where: whereForCountries,
      _count: { _all: true },
      orderBy: { _count: { countryCode: "desc" } },
      take: 30,
    }),
    prisma.job.groupBy({
      by: ["category"],
      where: whereForCategories,
      _count: { _all: true },
      orderBy: { _count: { category: "desc" } },
      take: 50,
    }),
  ]);
  return {
    countries: countries.map((c) => ({ value: c.countryCode, count: c._count._all })),
    categories: categories.map((c) => ({ value: c.category, count: c._count._all })),
  };
}
