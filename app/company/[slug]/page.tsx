import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";
import { Prisma } from "@/lib/generated/prisma/client";
import { countListed, listJobs, NEWEST } from "@/lib/jobs/listing";
import { JobListItem } from "@/app/_components/JobListItem";
import { InitialsAvatar } from "@/app/jobs/_components/InitialsAvatar";
import { countryName, hasCategory } from "@/lib/format";
import { industryBySlug } from "@/lib/companies/industries";
import { PUBLIC_JOB, publicJobSql } from "@/lib/jobs/visible";
import { sourceType } from "@/lib/api/sources";
import { pageOpenGraph } from "@/lib/seo/og";
import { countyBySlug, NATIONS, type Nation } from "@/lib/uk/counties";

const ATS_LABEL: Record<string, string> = {
  greenhouse: "Greenhouse",
  lever: "Lever",
  ashby: "Ashby",
  smartrecruiters: "SmartRecruiters",
  workday: "Workday",
  workable: "Workable",
  company_site: "its own website",
  recruitmentrevolution: "Recruitment Revolution",
};

export const dynamic = "force-dynamic";

const LOCATIONS = { orderBy: [{ nation: "asc" as const }, { county: "asc" as const }, { town: "asc" as const }] };

async function getCompany(slug: string) {
  const company = await prisma.company.findUnique({ where: { slug }, include: { locations: LOCATIONS } });
  if (company) return company;
  // Addresses used to drop words such as "group"; send old links to the new one.
  const renamed = await prisma.company.findFirst({
    where: { slug: { startsWith: `${slug}-` } },
    orderBy: { jobCount: "desc" },
    select: { slug: true },
  });
  if (renamed) permanentRedirect(`/company/${renamed.slug}`);
  return null;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const company = await getCompany(slug);
  if (!company) return { title: "Company not found", robots: { index: false } };
  const where = company.countryCodes.slice(0, 3).map(countryName).join(", ");
  const desc = company.jobCount === 0 ? `${company.name}: UK locations, website and careers page on Toplisters.` : `${company.jobCount} open ${company.jobCount === 1 ? "role" : "roles"} at ${company.name}${
    where ? ` across ${where}` : ""
  }. Apply directly — logo, locations, and live openings on Toplisters.`;
  return {
    title: `${company.name} jobs`,
    description: desc,
    // Nothing useful for a searcher yet.
    ...(company.jobCount === 0 && !company.website ? { robots: { index: false } } : {}),
    alternates: { canonical: `/company/${company.slug}` },
    openGraph: pageOpenGraph({
      title: `Jobs at ${company.name}`,
      description: desc,
      url: `/company/${company.slug}`,
      image: `/company/${company.slug}/opengraph-image`,
    }),
    twitter: { card: "summary_large_image", images: [`/company/${company.slug}/opengraph-image`] },
  };
}

function flagEmoji(cc: string): string {
  if (cc.length !== 2) return "";
  return cc.toUpperCase().replace(/[A-Z]/g, (c) => String.fromCodePoint(0x1f1e6 + c.charCodeAt(0) - 65));
}

const PAGE_SIZE = 50;

export default async function CompanyPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  const { slug } = await params;
  const page = Math.max(1, Number.parseInt((await searchParams).page ?? "1", 10) || 1);
  const company = await getCompany(slug);
  if (!company) notFound();

  const names = { companyName: { in: company.companyNames } };
  const listed = Prisma.sql`company_name = ANY(${company.companyNames}) AND ${publicJobSql()}`;
  const industry = industryBySlug(company.industry);
  const [jobs, cards, open, all, similar] = await Promise.all([
    listJobs({
      filters: listed,
      order: Prisma.sql`is_active DESC, ${NEWEST}`,
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    countListed(listed),
    prisma.job.count({ where: { ...names, isActive: true } }),
    prisma.job.count({ where: { ...names, ...PUBLIC_JOB } }),
    industry
      ? prisma.company.findMany({
          where: {
            ukEmployer: true,
            industry: industry.slug,
            id: { not: company.id },
            ...(company.locations.length > 0
              ? { locations: { some: { county: { in: [...new Set(company.locations.map((l) => l.county))] } } } }
              : {}),
          },
          orderBy: [{ jobCount: "desc" }, { name: "asc" }],
          take: 8,
          select: { slug: true, name: true, jobCount: true },
        })
      : [],
  ]);
  const pages = Math.max(1, Math.ceil(cards / PAGE_SIZE));
  // Without an official industry, use the kind of job they advertise most.
  const category = company.categories.find(hasCategory);
  const badge = industry
    ? { label: industry.name, href: `/jobs?industry=${industry.slug}` }
    : category
      ? { label: category, href: `/jobs?${new URLSearchParams({ category, ...(company.ukEmployer ? { country: "GB" } : {}) })}` }
      : null;

  // Which direct ATS platform(s) actually sourced this company's jobs.
  const directPlatforms = [
    ...new Set(jobs.filter((j) => sourceType(j.source) === "direct").map((j) => j.source)),
  ]
    .map((s) => ATS_LABEL[s] ?? null)
    .filter(Boolean) as string[];

  const byNation = new Map<string, Map<string, string[]>>();
  for (const l of company.locations) {
    const counties = byNation.get(l.nation) ?? new Map<string, string[]>();
    byNation.set(l.nation, counties);
    counties.set(l.county, [...(counties.get(l.county) ?? []), l.town]);
  }
  const outside = company.countryCodes.filter((cc) => cc !== "GB");
  const website = company.website ?? (company.domain ? `https://${company.domain}` : null);

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <SiteHeader />
      <main className="mx-auto w-full max-w-4xl flex-1 px-6 py-10">
        <nav className="mb-6 text-sm text-foreground/50">
          <Link href="/companies" className="hover:text-foreground">Companies</Link>
          <span className="mx-1.5">/</span>
          <span className="text-foreground/70">{company.name}</span>
        </nav>

        <header className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-start">
          <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-foreground/10 bg-muted">
            {company.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={company.logoUrl} alt={`${company.name} logo`} className="max-h-12 max-w-12 object-contain" />
            ) : (
              <InitialsAvatar name={company.name} className="size-full" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-3xl font-semibold tracking-tight">{company.name}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-foreground/60">
              <span className="font-medium text-foreground/80">
                {open} open {open === 1 ? "job" : "jobs"}
              </span>
              {badge ? (
                <Link
                  href={badge.href}
                  title="See jobs at similar companies"
                  className="rounded-full border border-foreground/25 px-2.5 py-0.5 text-xs font-medium text-foreground underline-offset-2 hover:border-foreground/60 hover:underline"
                >
                  {badge.label}
                </Link>
              ) : null}
              {website ? (
                <a
                  href={website}
                  target="_blank"
                  rel="noopener nofollow"
                  className="underline underline-offset-2 hover:text-foreground"
                >
                  {new URL(website).hostname.replace(/^www\./, "")} ↗
                </a>
              ) : null}
              {company.licensedSponsor ? (
                <span className="rounded-full border border-foreground/15 bg-muted px-2 py-0.5 text-xs text-foreground/80">
                  Licensed visa sponsor
                </span>
              ) : null}
              {directPlatforms.length > 0 ? (
                <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  Direct from {directPlatforms.join(", ")}
                </span>
              ) : company.hasDirect ? (
                <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  Direct apply
                </span>
              ) : null}
              {company.visaFriendly ? (
                <span className="rounded-full border border-foreground/15 bg-muted px-2 py-0.5 text-xs">
                  Some roles offer visa sponsorship
                </span>
              ) : null}
            </div>

            {company.companyNumber ? (
              <p className="mt-2 text-sm text-foreground/75">
                Registered at Companies House as{" "}
                <a
                  href={`https://find-and-update.company-information.service.gov.uk/company/${company.companyNumber}`}
                  target="_blank"
                  rel="noopener"
                  className="underline underline-offset-2"
                >
                  {company.legalName} ({company.companyNumber}) ↗
                </a>
                {company.registeredStatus?.startsWith("Active") ? null : (
                  <strong className="text-foreground">. Status: {company.registeredStatus}</strong>
                )}
              </p>
            ) : null}

            {company.careersUrl ? (
              <a
                href={company.careersUrl}
                target="_blank"
                rel="noopener nofollow"
                className="mt-4 inline-flex rounded-md bg-foreground px-4 py-2 text-sm font-semibold text-background hover:bg-foreground/90"
              >
                Company careers page ↗
              </a>
            ) : null}

            {outside.length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {company.countryCodes.map((cc) => (
                  <span
                    key={cc}
                    className="inline-flex items-center gap-1 rounded-full border border-foreground/10 bg-muted px-2 py-0.5 text-xs text-foreground/70"
                  >
                    <span aria-hidden>{flagEmoji(cc)}</span>
                    {countryName(cc)}
                  </span>
                ))}
              </div>
            ) : null}

            {company.locations.length === 0 && company.cities.length > 0 ? (
              <p className="mt-2 text-xs text-foreground/45">
                Locations: {company.cities.slice(0, 12).join(" · ")}
                {company.cities.length > 12 ? " …" : ""}
              </p>
            ) : null}
          </div>
        </header>

        {byNation.size > 0 ? (
          <section aria-labelledby="uk-locations" className="mb-8">
            <h2 id="uk-locations" className="text-lg font-semibold">UK locations</h2>
            {[...byNation].map(([nation, counties]) => (
              <div key={nation} className="mt-3">
                <h3 className="text-sm font-medium text-foreground/80">{NATIONS[nation as Nation]}</h3>
                <ul className="mt-1 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                  {[...counties].map(([county, towns]) => (
                    <li key={county} className="text-foreground/75">
                      <Link href={`/companies?county=${county}`} className="font-medium text-foreground underline-offset-2 hover:underline">
                        {countyBySlug(county)?.name}
                      </Link>
                      : {towns.slice(0, 6).join(", ")}
                      {towns.length > 6 ? ` and ${towns.length - 6} more` : ""}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        ) : null}

        <h2 className="text-lg font-semibold">Jobs at {company.name}</h2>
        <p className="mb-3 mt-1 text-sm text-foreground/70">
          {open} open{all > open ? `, ${(all - open).toLocaleString("en-GB")} closed` : ""}
          {cards < all ? ". A job open in several places is shown once." : ""}
        </p>
        {jobs.length === 0 ? (
          <p className="rounded-xl border border-dashed border-foreground/15 p-8 text-center text-sm text-foreground/50">
            {company.careersUrl
              ? "We don't list any of their jobs right now. Their careers page may have some."
              : "We don't list any of their jobs right now."}
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-3">
            {jobs.map((job) => (
              <li key={job.id} className="min-w-0">
                <JobListItem job={job} />
              </li>
            ))}
          </ul>
        )}

        {pages > 1 ? (
          <nav aria-label="Pages" className="mt-6 flex items-center gap-4 text-sm">
            {page > 1 ? <Link href={`/company/${company.slug}?page=${page - 1}`} className="underline underline-offset-2">Previous</Link> : null}
            <span className="text-foreground/70">Page {page} of {pages}</span>
            {page < pages ? <Link href={`/company/${company.slug}?page=${page + 1}`} className="underline underline-offset-2">Next</Link> : null}
          </nav>
        ) : null}

        {similar.length > 0 ? (
          <section aria-labelledby="similar" className="mt-12 border-t border-foreground/10 pt-8">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="similar" className="text-lg font-semibold">Similar companies nearby</h2>
              {badge ? <Link href={badge.href} className="text-sm underline underline-offset-2">See their jobs</Link> : null}
            </div>
            <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
              {similar.map((c) => (
                <li key={c.slug}>
                  <Link href={`/company/${c.slug}`} className="font-medium underline-offset-2 hover:underline">{c.name}</Link>
                  <span className="text-foreground/70">
                    {" "}{c.jobCount === 0 ? "No jobs listed yet" : `${c.jobCount} ${c.jobCount === 1 ? "job" : "jobs"}`}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </main>
      <SiteFooter />
    </div>
  );
}
