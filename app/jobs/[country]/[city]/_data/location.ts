import "server-only";
import { prisma } from "@/lib/db";
import { cityToSlug } from "@/lib/locations";

/** Cities with fewer jobs keep a page, but search engines are told to skip it. */
export const MIN_JOBS_FOR_PAGE = 5; // Spec line 167

export interface SiblingCity {
  name: string;
  slug: string;
  jobCount: number;
}

/**
 * Other cities in the same country that have their own landing page
 * (≥ MIN_JOBS_FOR_PAGE active roles), excluding the current one — TL-091
 * sibling interlinking. Ordered by volume so the busiest siblings lead.
 */
export async function fetchSiblingCities(
  countryCode: string,
  exclude: string[],
  limit = 12,
): Promise<SiblingCity[]> {
  const groups = await prisma.job.groupBy({
    by: ["city"],
    where: { countryCode, isActive: true, city: { not: null } },
    _count: { _all: true },
    orderBy: { _count: { city: "desc" } },
  });

  return groups
    .filter(
      (g) =>
        g.city && !exclude.includes(g.city) && g._count._all >= MIN_JOBS_FOR_PAGE,
    )
    .slice(0, limit)
    .map((g) => ({
      name: g.city!,
      slug: cityToSlug(g.city!),
      jobCount: g._count._all,
    }));
}

export interface LocationStats {
  totalJobs: number;
  topCategories: { name: string; count: number }[];
  topCompanies: { name: string; count: number }[];
  /** Yearly USD equivalents across jobs with a known pay period. */
  salaryMin: number | null;
  salaryMax: number | null;
}

export interface LocationPageData {
  countryCode: string;
  city: string;
  /** Every spelling that shares this page. */
  cities: string[];
  stats: LocationStats;
}

/**
 * The city names in this country that share a URL slug, most used first, or an
 * empty list. Closed jobs count, so a link from an old job still works.
 */
export async function resolveCity(countryCode: string, citySlug: string): Promise<string[]> {
  const cities = await prisma.job.groupBy({
    by: ["city"],
    where: { countryCode, city: { not: null } },
    _count: { _all: true },
    orderBy: { _count: { city: "desc" } },
  });
  return cities.flatMap(({ city }) => (city && cityToSlug(city) === citySlug.toLowerCase() ? [city] : []));
}

export async function fetchLocationPageData(
  countryCode: string,
  cities: string[],
): Promise<LocationPageData> {
  const where = { countryCode, city: { in: cities }, isActive: true };

  const [total, categoryGroups, companyGroups, salaryAgg] = await Promise.all([
    prisma.job.count({ where }),
    prisma.job.groupBy({
      by: ["category"],
      where,
      _count: { _all: true },
      orderBy: { _count: { category: "desc" } },
      take: 3,
    }),
    prisma.job.groupBy({
      by: ["companyName"],
      where,
      _count: { _all: true },
      orderBy: { _count: { companyName: "desc" } },
      take: 3,
    }),
    prisma.job.aggregate({
      where,
      _min: { salaryAnnualUsdMin: true },
      _max: { salaryAnnualUsdMax: true },
    }),
  ]);

  return {
    countryCode,
    city: cities[0],
    cities,
    stats: {
      totalJobs: total,
      topCategories: categoryGroups.map((g) => ({ name: g.category, count: g._count._all })),
      topCompanies: companyGroups.map((g) => ({ name: g.companyName, count: g._count._all })),
      salaryMin: salaryAgg._min.salaryAnnualUsdMin ?? null,
      salaryMax: salaryAgg._max.salaryAnnualUsdMax ?? null,
    },
  };
}
