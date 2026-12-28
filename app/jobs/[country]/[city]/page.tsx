import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { JobListItem } from "@/app/_components/JobListItem";
import { cityToSlug, countryToSlug, resolveCountrySlug } from "@/lib/locations";
import { countryName } from "@/lib/format";
import {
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

async function load(params: PageParams) {
  const iso = resolveCountrySlug(params.country);
  if (!iso) return { redirect404: true } as const;

  const canonicalCity = await resolveCity(iso, params.city);
  if (!canonicalCity) return { redirect404: true } as const;

  const canonicalCountrySlug = countryToSlug(iso);
  const canonicalCitySlug = cityToSlug(canonicalCity);
  const isCanonical =
    params.country === canonicalCountrySlug && params.city === canonicalCitySlug;

  if (!isCanonical) {
    return {
      redirectTo: `/jobs/${canonicalCountrySlug}/${canonicalCitySlug}` as const,
    };
  }

  const data = await fetchLocationPageData(iso, canonicalCity);
  if (!data) return { redirect404: true } as const;

  return { data, canonicalCountrySlug, canonicalCitySlug } as const;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<PageParams>;
}): Promise<Metadata> {
  const result = await load(await params);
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
    alternates: { canonical: url },
    openGraph: pageOpenGraph({ title, description, url }),
  };
}

export default async function LocationPage({
  params,
}: {
  params: Promise<PageParams>;
}) {
  const result = await load(await params);

  if ("redirectTo" in result && result.redirectTo) redirect(result.redirectTo);
  if ("redirect404" in result) notFound();

  const { data } = result;
  const country = countryName(data.countryCode);
  const siblingCities = await fetchSiblingCities(data.countryCode, data.city);

  const breadcrumbs = [
    { name: "Home", url: `${SITE_URL}/` },
    { name: "Browse jobs", url: `${SITE_URL}/jobs` },
    { name: country, url: `${SITE_URL}/jobs/${result.canonicalCountrySlug}` },
    {
      name: data.city,
      url: `${SITE_URL}/jobs/${result.canonicalCountrySlug}/${result.canonicalCitySlug}`,
    },
  ];
  const listItems = data.jobs.map((job, i) => ({
    position: i + 1,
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
          {data.stats.totalJobs === 1 ? "role" : "roles"} in {data.city} across{" "}
          {data.stats.topCompanies.length} hiring{" "}
          {data.stats.topCompanies.length === 1 ? "company" : "companies"}, refreshed
          daily from public job boards.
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

      <section>
        <h2 className="mb-4 text-sm font-medium uppercase tracking-wider text-foreground/60">
          Open roles
        </h2>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.jobs.map((job) => (
            <li key={job.id} className="min-w-0">
              <JobListItem job={job} />
            </li>
          ))}
        </ul>
      </section>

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
