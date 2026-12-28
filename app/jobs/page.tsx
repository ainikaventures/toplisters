import { industryBySlug } from "@/lib/companies/industries";
import Link from "next/link";
import type { Metadata } from "next";
import type { $Enums } from "@/lib/generated/prisma/client";
import {
  fetchJobs,
  fetchFacets,
  PAGE_SIZE,
  type JobFilters,
  type VisaSponsorFilter,
} from "./_data/query";
import { JobListItem } from "@/app/_components/JobListItem";
import { JobsFilters } from "./_components/JobsFilters";
import { Pagination } from "./_components/Pagination";
import { AdSlot } from "@/components/ads/AdSlot";
import { BreadcrumbJsonLd } from "@/components/schema/BreadcrumbJsonLd";
import { ItemListJsonLd } from "@/components/schema/ItemListJsonLd";
import { TrackJobsList } from "@/components/analytics/TrackJobsList";
import { pageOpenGraph } from "@/lib/seo/og";
import { slugify } from "@/lib/slug";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

export const metadata: Metadata = {
  title: "Browse jobs",
  description:
    "Search remote and on-site roles from across the world. Filter by country, category, work mode, salary, and more.",
  alternates: { canonical: `${SITE_URL}/jobs` },
  openGraph: pageOpenGraph({
    title: "Browse jobs · Toplisters.xyz",
    description:
      "Search remote and on-site roles worldwide. Filter by country, category, work mode, salary.",
    url: `${SITE_URL}/jobs`,
  }),
};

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

export default async function JobsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;

  const filters: JobFilters = {
    q: pickString(params.q),
    country: pickString(params.country),
    category: pickString(params.category),
    industry: industryBySlug(pickString(params.industry))?.slug ?? null,
    workMode: pickEnum<$Enums.WorkMode>(params.workMode, WORK_MODE_VALUES),
    jobType: pickEnum<$Enums.JobType>(params.jobType, JOB_TYPE_VALUES),
    collarType: pickEnum<$Enums.CollarType>(params.collarType, COLLAR_VALUES),
    salaryMin: pickInt(params.salaryMin),
    salaryMax: pickInt(params.salaryMax),
    visaSponsor: pickEnum<VisaSponsorFilter>(params.visaSponsor, VISA_VALUES),
  };
  const page = Math.max(1, pickInt(params.page) ?? 1);
  const industry = industryBySlug(filters.industry);

  const [{ jobs, total }, facets] = await Promise.all([
    fetchJobs(filters, page),
    fetchFacets(filters),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  // Strip undefined/array values so Pagination can build clean URLs.
  const cleanParams: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) {
    if (typeof v === "string" && v.trim()) cleanParams[k] = v;
  }

  const breadcrumbs = [
    { name: "Home", url: `${SITE_URL}/` },
    { name: "Browse jobs", url: `${SITE_URL}/jobs` },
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
      <TrackJobsList listType="all" totalJobs={total} />
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{industry ? `${industry.name} jobs` : "Browse jobs"}</h1>
          <p className="text-sm text-foreground/60">
            {total.toLocaleString()} active {total === 1 ? "role" : "roles"}
            {filters.q ? ` matching "${filters.q}"` : ""}
            {industry ? " at companies in this industry. " : null}
            {industry ? <Link href="/jobs" className="underline underline-offset-2">See all jobs</Link> : null}
          </p>
        </div>
      </header>

      <div className="grid gap-8 lg:grid-cols-[260px_1fr]">
        <aside className="lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:self-start lg:overflow-y-auto">
          <JobsFilters filters={filters} facets={facets} />
        </aside>

        <main className="flex flex-col gap-8">
          {jobs.length === 0 ? (
            <EmptyState hasFilters={hasAnyFilter(filters)} />
          ) : (
            <>
              <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {jobs.map((job) => (
                  <li key={job.id} className="min-w-0">
                    <JobListItem job={job} />
                  </li>
                ))}
              </ul>
              <AdSlot placement="list" />
              <Pagination
                page={page}
                totalPages={totalPages}
                searchParams={cleanParams}
              />
            </>
          )}
        </main>
      </div>
    </div>
  );
}

function hasAnyFilter(filters: JobFilters): boolean {
  return Object.values(filters).some((v) => v !== null && v !== "");
}

function EmptyState({ hasFilters }: { hasFilters: boolean }) {
  return (
    <div className="rounded-xl border border-dashed border-foreground/15 px-8 py-16 text-center">
      <h2 className="text-lg font-semibold">No jobs match</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-foreground/60">
        {hasFilters
          ? "Try clearing some filters or broadening the search."
          : "The aggregator hasn't run yet — try `npm run worker -- --once` from the project root."}
      </p>
      {hasFilters ? (
        <a
          href="/jobs"
          className="mt-6 inline-block rounded-md border border-foreground/15 px-4 py-2 text-sm font-medium hover:border-foreground/40"
        >
          Clear filters
        </a>
      ) : null}
    </div>
  );
}
