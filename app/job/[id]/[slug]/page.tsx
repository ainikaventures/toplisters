import Link from "next/link";
import type { Metadata } from "next";
import type { Job } from "@/lib/generated/prisma/client";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { slugify } from "@/lib/slug";
import { readable } from "@/lib/sources/utils";
import { countryName, hasCategory, jobTypeLabel, locationLabel, salaryLabel, relativeTime } from "@/lib/format";
import { CityLink } from "@/app/_components/CityLink";
import { LocationBadge } from "@/app/_components/LocationBadge";
import { hasPublicPage } from "@/lib/jobs/visible";
import { companyKey } from "@/lib/companies/names";
import { getSource, jobAttribution } from "@/lib/sources";
import { HeroBanner } from "./_components/HeroBanner";
import { ClosedNotice } from "./_components/ClosedNotice";
import { ApplyButton } from "./_components/ApplyButton";
import { JobJsonLd } from "./_components/JobJsonLd";
import { SimilarJobs } from "./_components/SimilarJobs";
import { fetchSimilarJobs } from "./_data/related";
import { otherLocations } from "@/lib/jobs/listing";
import { VisaPanel } from "./_components/VisaPanel";
import { highlightEvidence } from "@/lib/classify/visa-highlight";
import { detectVisaSponsorshipDetail } from "@/lib/classify/visa";
import { AdSlot } from "@/components/ads/AdSlot";
import { BreadcrumbJsonLd } from "@/components/schema/BreadcrumbJsonLd";
import { Breadcrumbs, type BreadcrumbItem } from "@/components/seo/Breadcrumbs";
import { pageOpenGraph } from "@/lib/seo/og";
import { cityJobsPath, countryToSlug } from "@/lib/locations";

export const dynamic = "force-dynamic";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

interface PageParams {
  id: string;
  slug: string;
}

async function getJob(id: string) {
  try {
    const job = await prisma.job.findUnique({ where: { id } });
    return job && readable(job);
  } catch (error) {
    // Next's own log line doesn't say which page failed.
    console.error(`[job page] ${id} failed to load:`, error);
    throw error;
  }
}

/**
 * Build a STRUCTURED meta description from job fields. SEO best practice
 * for job-board SERPs is to lead with the role's identifying facts —
 * title, employer, location, salary — before any description prose, so
 * scanners in the SERP see what they need without parsing a sentence.
 *
 * Template shape (subject to ≤160 char cap):
 *   "{Title} at {Company} in {Location} — {Salary}. {Cleaned snippet}"
 *
 * The snippet is the description text with leading ALL-CAPS section
 * headers ("WHO WE ARE", "OVERVIEW", "ABOUT STRIPE") and other heading
 * tokens stripped. When there's no room left after the lead, the snippet
 * is omitted entirely — the lead alone is still a usable meta.
 */
function cleanedSnippet(text: string): string {
  let cleaned = text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[^\p{L}\p{N}]+/u, "")
    .trim();

  const words = cleaned.split(" ");
  let skip = 0;
  while (skip < words.length && skip < 12) {
    const w = words[skip];
    if (!w) {
      skip++;
      continue;
    }
    const core = w.replace(/[^\p{L}\p{N}]+$/u, "");
    if (core.length === 0) {
      skip++;
      continue;
    }
    if (/\p{Ll}/u.test(core)) break;
    skip++;
  }
  if (skip > 0 && skip < words.length) {
    cleaned = words.slice(skip).join(" ").trim();
  }
  return cleaned;
}

function jobMetaDescription(job: Job): string {
  const location = locationLabel(job);
  const salary = salaryLabel(job);

  let lead = `${job.title} at ${job.companyName}`;
  if (location && location !== "Unknown") lead += ` in ${location}`;
  if (salary) lead += ` — ${salary}`;

  const snippet = cleanedSnippet(job.descriptionText);

  // No room left for a snippet? The lead alone is still a structured,
  // SEO-friendly meta. Hard cap 160 just in case the lead itself is long.
  if (lead.length >= 140 || snippet.length === 0) {
    return lead.length <= 160 ? lead : lead.slice(0, 159).trim() + "…";
  }

  const combined = `${lead}. ${snippet}`;
  if (combined.length <= 160) return combined;

  const slice = combined.slice(0, 160);
  const sentenceEnd = slice.lastIndexOf(". ");
  if (sentenceEnd > lead.length) return slice.slice(0, sentenceEnd + 1);
  const wordEnd = slice.lastIndexOf(" ");
  return (wordEnd > lead.length ? slice.slice(0, wordEnd) : slice) + "…";
}

export async function generateMetadata({
  params,
}: {
  params: Promise<PageParams>;
}): Promise<Metadata> {
  const { id } = await params;
  const job = await getJob(id);
  if (!job || !hasPublicPage(job)) return { title: "Job not found" };

  const description = jobMetaDescription(job);
  const canonical = `${SITE_URL}/job/${job.id}/${slugify(job.title)}`;
  // Explicit, or pageOpenGraph's site-card default would shadow the
  // per-job card from ./opengraph-image.tsx.
  const image = `/job/${job.id}/${slugify(job.title)}/opengraph-image`;

  return {
    title: `${job.title} — ${job.companyName}`,
    description,
    alternates: { canonical },
    ...(job.isActive ? {} : { robots: { index: false } }),
    openGraph: pageOpenGraph({
      title: `${job.title} at ${job.companyName}`,
      description,
      url: canonical,
      image,
    }),
    twitter: { card: "summary_large_image", images: [image] },
  };
}

export default async function JobDetailPage({
  params,
}: {
  params: Promise<PageParams>;
}) {
  const { id, slug } = await params;
  const job = await getJob(id);
  if (!job) notFound();
  if (!hasPublicPage(job)) {
    // A copy of a job the employer now lists here themselves. Temporary, because
    // copies come back if the employer's own jobs stop arriving.
    const employer = job.isReplaced
      ? await prisma.company.findFirst({ where: { normalizedName: companyKey(job.companyName) }, select: { slug: true } })
      : null;
    if (employer) redirect(`/company/${employer.slug}`);
    notFound();
  }

  // Canonical-redirect mismatched slugs so search engines settle on one URL.
  const canonicalSlug = slugify(job.title);
  if (slug !== canonicalSlug) {
    redirect(`/job/${id}/${canonicalSlug}`);
  }

  const source = getSource(job.source);
  const attribution = source ? jobAttribution(job, source.displayName) : null;
  const salary = salaryLabel(job);
  const visa = detectVisaSponsorshipDetail(job.descriptionText);
  const [similar, elsewhere, company] = await Promise.all([
    fetchSimilarJobs(job),
    job.isActive ? otherLocations(job) : [],
    prisma.company.findFirst({ where: { companyNames: { has: job.companyName } }, select: { slug: true } }),
  ]);
  const similarHref = `/jobs?${new URLSearchParams({
    ...(hasCategory(job.category) ? { category: job.category } : {}),
    ...(job.countryCode !== "ZZ" ? { country: job.countryCode } : {}),
  })}`;

  // Breadcrumb ladder. ZZ ("unknown") jobs degrade to a 2-step trail so
  // we don't link to a nonexistent country page. The visible component
  // and the BreadcrumbJsonLd share the same trail (different href shapes
  // — JSON-LD wants absolute URLs, visible nav wants relative paths).
  const trail: BreadcrumbItem[] = [
    { name: "All jobs", href: "/jobs" },
  ];
  if (job.countryCode && job.countryCode !== "ZZ") {
    const countrySlug = countryToSlug(job.countryCode);
    trail.push({
      name: countryName(job.countryCode),
      href: `/jobs/${countrySlug}`,
    });
    const cityPath = cityJobsPath(job.city, job.countryCode);
    if (job.city && cityPath) {
      trail.push({
        name: job.city,
        href: cityPath,
      });
    }
  }
  trail.push({
    name: job.title,
    href: `/job/${job.id}/${canonicalSlug}`,
  });

  const breadcrumbs = [
    { name: "Home", url: `${SITE_URL}/` },
    ...trail.map((t) => ({ name: t.name, url: `${SITE_URL}${t.href}` })),
  ];

  return (
    <article className="mx-auto max-w-4xl px-6 py-10">
      {/* Google needs the real posting date. */}
      <JobJsonLd job={job} siteUrl={SITE_URL} />
      <BreadcrumbJsonLd items={breadcrumbs} />
      <Breadcrumbs className="mb-6" items={trail} />

      <HeroBanner companyName={job.companyName} logoUrl={job.companyLogoUrl} />

      <header className="mt-8 flex flex-col gap-4">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          {job.title}
        </h1>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-foreground/70">
          {company ? (
            <Link href={`/company/${company.slug}`} className="font-medium text-foreground underline underline-offset-2">
              {job.companyName}
            </Link>
          ) : (
            <span className="font-medium text-foreground">{job.companyName}</span>
          )}
          {job.city ? <CityLink city={job.city} countryCode={job.countryCode} /> : null}
          <LocationBadge countryCode={job.countryCode} locationText={job.locationText} />
          {salary ? <span>{salary}</span> : null}
          {jobTypeLabel(job.jobType) ? <span>{jobTypeLabel(job.jobType)}</span> : null}
          <span>{job.postedDateKnown ? "Posted" : "Added here"} {relativeTime(job.postedDate)}</span>
          {job.closingDate ? (
            <span>
              Closes {job.closingDate.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}
            </span>
          ) : null}
          {job.workMode !== "unknown" ? (
            <span className="rounded-full border border-foreground/15 px-2 py-0.5 text-xs uppercase tracking-wider">
              {job.workMode}
            </span>
          ) : null}
          {hasCategory(job.category) ? (
            <Link
              href={similarHref}
              className="rounded-full border border-foreground/25 px-2.5 py-0.5 text-xs font-medium text-foreground underline-offset-2 hover:border-foreground/60 hover:underline"
            >
              {job.category}
            </Link>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          {job.isActive ? (
            <ApplyButton
              jobId={job.id}
              company={job.companyName}
              city={job.city}
              countryCode={job.countryCode}
              isRemote={job.workMode === "remote"}
            />
          ) : (
            <ClosedNotice />
          )}
          {attribution ? (
            <span className="text-xs text-foreground/50">
              {attribution.before}
              <a
                href={attribution.href}
                  target="_blank"
                rel={attribution.rel}
                className="underline-offset-2 hover:underline"
              >
                {attribution.linkText}
              </a>
              {attribution.after}
            </span>
          ) : null}
        </div>
      </header>

      {elsewhere.length > 0 ? (
        <nav aria-label="Other locations" className="mt-6 text-sm text-foreground/70">
          <span className="font-medium text-foreground">Also open in: </span>
          {elsewhere.map((o, i) => (
            <span key={o.id}>
              {i > 0 ? " · " : null}
              <Link href={`/job/${o.id}/${slugify(o.title)}`} className="underline underline-offset-2 hover:text-foreground">
                {o.city}
              </Link>
            </span>
          ))}
        </nav>
      ) : null}

      <VisaPanel job={job} visa={visa} />

      {job.descriptionHtml ? (
        <div
          className="visa-evidence prose prose-sm mt-10 max-w-none text-foreground/90 [&_a]:text-foreground [&_a]:underline [&_h2]:mt-6 [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:mt-4 [&_h3]:font-semibold [&_li]:my-1 [&_p]:my-3 [&_ul]:list-disc [&_ul]:pl-6"
          // eslint-disable-next-line react/no-danger
          dangerouslySetInnerHTML={{ __html: highlightEvidence(job.descriptionHtml, visa) }}
        />
      ) : (
        <p className="mt-10 text-sm text-foreground/60">
          No description provided by the source.
        </p>
      )}

      {job.skills.length > 0 ? (
        <section className="mt-10">
          <h2 className="mb-3 text-sm font-medium uppercase tracking-wider text-foreground/60">
            Skills
          </h2>
          <ul className="flex flex-wrap gap-2">
            {job.skills.map((skill) => (
              <li
                key={skill}
                className="rounded-full bg-muted px-3 py-1 text-xs font-medium"
              >
                {skill}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <AdSlot placement="detail" />
      <SimilarJobs jobs={similar} href={similarHref} />
    </article>
  );
}
