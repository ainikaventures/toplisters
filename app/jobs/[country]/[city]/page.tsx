import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import Link from "next/link";
import { JobListItem } from "@/app/_components/JobListItem";
import { cityToSlug, countryToSlug, resolveCountrySlug } from "@/lib/locations";
import { countryName } from "@/lib/format";
import { JobsFilters } from "@/app/jobs/_components/JobsFilters";
import { Pagination } from "@/app/jobs/_components/Pagination";
import { fetchFacets, fetchJobs, PAGE_SIZE } from "@/app/jobs/_data/query";
import { readListParams, type ListParams } from "@/app/jobs/_data/params";
import {
  MIN_JOBS_FOR_PAGE,
  fetchLocationPageData,
  fetchSiblingCities,
  resolveCity,
} from "./_data/location";
import { BreadcrumbJsonLd } from "@/components/schema/BreadcrumbJsonLd";
import { ItemListJsonLd } from "@/components/schema/ItemListJsonLd";
import { Breadcrumbs } from "@/components/seo/Breadcrumbs";
import { TrackJobsList } from "@/components/analytics/TrackJobsList";
import { pageOpenGraph } from "@/lib/seo/og";
import { slugify } from "@/lib/slug";

export const dynamic = "force-dynamic";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

interface PageParams {
  country: string;
  city: string;
}

const load = cache(async (countrySlug: string, citySlug: string) => {
  const iso = resolveCountrySlug(countrySlug);
  if (!iso) return { redirect404: true } as const;

  const cities = await resolveCity(iso, citySlug);
  if (cities.length === 0) return { redirect404: true } as const;

  const canonicalCountrySlug = countryToSlug(iso);
  const canonicalCitySlug = cityToSlug(cities[0]);
  const isCanonical =
    countrySlug === canonicalCountrySlug && citySlug === canonicalCitySlug;

  if (!isCanonical) {
    return {
      redirectTo: `/jobs/${canonicalCountrySlug}/${canonicalCitySlug}` as const,
    };
  }

  const data = await fetchLocationPageData(iso, cities);
  return { data, canonicalCountrySlug, canonicalCitySlug } as const;
});

export async function generateMetadata({
  params,
}: {
  params: Promise<PageParams>;
}): Promise<Metadata> {
  const { country: countrySlug, city: citySlug } = await params;
  const result = await load(countrySlug, citySlug);
  if ("redirect404" in result || "redirectTo" in result) {
    return { title: "Jobs in this location" };
  }
  const { data, canonicalCountrySlug, canonicalCitySlug } = result;
  const country = countryName(data.countryCode);
  const jobsLabel = data.stats.totalJobs === 1 ? "job" : "jobs";
  const rolesLabel = data.stats.totalJobs === 1 ? "role" : "roles";
  const url = `${SITE_URL}/jobs/${canonicalCountrySlug}/${canonicalCitySlug}`;
  const title = `${data.stats.totalJobs} ${jobsLabel} in ${data.city}, ${country}`;
  const description = `Browse ${data.stats.totalJobs.toLocaleString()} active ${rolesLabel} in ${data.city}, ${country}. Updated daily from public job boards.`;
  return {
    title,
    description,
    ...(data.stats.totalJobs < MIN_JOBS_FOR_PAGE ? { robots: { index: false } } : {}),
    alternates: { canonical: url },
    openGraph: pageOpenGraph({ title, description, url }),
  };
}

export default async function LocationPage({
  params,
  searchParams,
}: {
  params: Promise<PageParams>;
  searchParams: Promise<ListParams>;
}) {
  const { country: countrySlug, city: citySlug } = await params;
  const result = await load(countrySlug, citySlug);

  if ("redirectTo" in result && result.redirectTo) redirect(result.redirectTo);
  if ("redirect404" in result) notFound();

  const { data } = result;
  const country = countryName(data.countryCode);
  const basePath = `/jobs/${result.canonicalCountrySlug}/${result.canonicalCitySlug}`;
  const list = readListParams(await searchParams);
  const { page, sort } = list;
  const filters = { ...list.filters, country: data.countryCode, cities: data.cities };
  const [siblingCities, { jobs, total }, facets] = await Promise.all([
    fetchSiblingCities(data.countryCode, data.cities),
    fetchJobs(filters, page, sort),
    fetchFacets(filters),
  ]);

  const breadcrumbs = [
    { name: "Home", url: `${SITE_URL}/` },
    { name: "Browse jobs", url: `${SITE_URL}/jobs` },
    { name: country, url: `${SITE_URL}/jobs/${result.canonicalCountrySlug}` },
    {
      name: data.city,
      url: `${SITE_URL}/jobs/${result.canonicalCountrySlug}/${result.canonicalCitySlug}`,
    },
  ];
  const listItems = jobs.map((job, i) => ({
    position: (page - 1) * PAGE_SIZE + i + 1,
    url: `${SITE_URL}/job/${job.id}/${slugify(job.title)}`,
    name: job.title,
  }));

  return (
    <div className="mx-auto max-w-7xl px-6 py-10">
      <BreadcrumbJsonLd items={breadcrumbs} />
      <ItemListJsonLd items={listItems} />
      <TrackJobsList
        listType="city"
        country={data.countryCode}
        city={data.city}
        totalJobs={data.stats.totalJobs}
      />
      <Breadcrumbs
        className="mb-6"
        items={[
          { name: "All jobs", href: "/jobs" },
          { name: country, href: `/jobs/${result.canonicalCountrySlug}` },
          { name: data.city, href: `/jobs/${result.canonicalCountrySlug}/${result.canonicalCitySlug}` },
        ]}
      />

      <header className="mb-8 flex flex-col gap-3">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Jobs in {data.city}, {country}
        </h1>
        <p className="max-w-2xl text-sm text-foreground/70">
          {data.stats.totalJobs.toLocaleString()} active{" "}
          {data.stats.totalJobs === 1 ? "role" : "roles"} in {data.city}, refreshed daily.
        </p>
      </header>

      <section className="mb-10 grid gap-4 sm:grid-cols-3">
        <StatCard label="Top categories">
          {data.stats.topCategories.length > 0 ? (
            <ul className="space-y-1">
              {data.stats.topCategories.map((c) => (
                <li key={c.name} className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="truncate">{c.name}</span>
                  <span className="text-foreground/50">{c.count}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-foreground/50">—</p>
          )}
        </StatCard>
        <StatCard label="Top hiring companies">
          {data.stats.topCompanies.length > 0 ? (
            <ul className="space-y-1">
              {data.stats.topCompanies.map((c) => (
                <li key={c.name} className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="truncate">{c.name}</span>
                  <span className="text-foreground/50">{c.count}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-foreground/50">—</p>
          )}
        </StatCard>
        <StatCard label="Salary range">
          {data.stats.salaryMin || data.stats.salaryMax ? (
            <p className="text-sm">
              {formatSalary(data.stats.salaryMin)} – {formatSalary(data.stats.salaryMax)}
              <span className="ml-1 text-foreground/50">/ yr, approx. USD</span>
            </p>
          ) : (
            <p className="text-sm text-foreground/50">Not disclosed</p>
          )}
        </StatCard>
      </section>

      <div className="grid gap-8 lg:grid-cols-[260px_1fr]">
        <aside className="lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:self-start lg:overflow-y-auto">
          <JobsFilters filters={filters} facets={facets} sort={sort} basePath={basePath} />
        </aside>
        <section className="flex flex-col gap-6">
          <h2 className="text-sm font-medium uppercase tracking-wider text-foreground/60">
            {total.toLocaleString()} {total === 1 ? "job" : "jobs"}
            {total === data.stats.totalJobs ? "" : " match"}
          </h2>
          {jobs.length === 0 ? (
            <p className="rounded-xl border border-dashed border-foreground/15 px-8 py-12 text-center text-sm text-foreground/60">
              {data.stats.totalJobs === 0
                ? `We don't list any open jobs in ${data.city} right now.`
                : "No jobs match. Try clearing some filters."}
            </p>
          ) : (
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {jobs.map((job) => (
                <li key={job.id} className="min-w-0">
                  <JobListItem job={job} />
                </li>
              ))}
            </ul>
          )}
          <Pagination
            page={page}
            totalPages={Math.max(1, Math.ceil(total / PAGE_SIZE))}
            searchParams={list.cleanParams}
            basePath={basePath}
          />
        </section>
      </div>

      {siblingCities.length > 0 ? (
        <section className="mt-12 border-t border-foreground/10 pt-8">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-foreground/60">
            Other cities in {country}
          </h2>
          <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
            {siblingCities.map((c) => (
              <li key={c.slug}>
                <Link
                  href={`/jobs/${result.canonicalCountrySlug}/${c.slug}`}
                  className="text-foreground/75 hover:text-foreground hover:underline"
                >
                  {c.name}
                  <span className="ml-1 text-xs text-foreground/45">
                    {c.jobCount}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-sm">
            <Link
              href={`/jobs/${result.canonicalCountrySlug}`}
              className="text-foreground/75 underline-offset-2 hover:text-foreground hover:underline"
            >
              ← All jobs in {country}
            </Link>
          </p>
        </section>
      ) : null}
    </div>
  );
}

function StatCard({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-foreground/10 bg-muted/40 p-4">
      <h3 className="mb-2 text-xs font-medium uppercase tracking-wider text-foreground/60">
        {label}
      </h3>
      {children}
    </div>
  );
}

function formatSalary(value: number | null): string {
  if (!value) return "—";
  if (value >= 1000) return `$${Math.round(value / 1000)}k`;
  return `$${value}`;
}
