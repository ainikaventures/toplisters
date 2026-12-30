import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";
import { InitialsAvatar } from "@/app/jobs/_components/InitialsAvatar";
import { LISTED_EMPLOYER } from "@/lib/companies/industries";
import { pageOpenGraph } from "@/lib/seo/og";
import { COUNTIES, countyBySlug, NATIONS, type Nation } from "@/lib/uk/counties";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 48;

interface Params {
  q?: string;
  page?: string;
  nation?: string;
  county?: string;
  world?: string;
}

function placeOf(params: Params) {
  const county = countyBySlug(params.county);
  const nation = !county && params.nation && params.nation in NATIONS ? (params.nation as Nation) : null;
  return { county, nation, name: county?.name ?? (nation ? NATIONS[nation] : "the UK") };
}

export async function generateMetadata({ searchParams }: { searchParams: Promise<Params> }): Promise<Metadata> {
  const params = await searchParams;
  const { county, nation, name } = placeOf(params);
  const title = `Companies hiring in ${name}`;
  const description = `Employers hiring in ${name}: where they are, their careers pages and their open jobs.`;
  const url = county ? `/companies?county=${county.slug}` : nation ? `/companies?nation=${nation}` : "/companies";
  return { title, description, alternates: { canonical: url }, openGraph: pageOpenGraph({ title, description, url }) };
}

function flagEmoji(cc: string): string {
  if (cc.length !== 2) return "";
  return cc.toUpperCase().replace(/[A-Z]/g, (c) => String.fromCodePoint(0x1f1e6 + c.charCodeAt(0) - 65));
}

export default async function CompaniesPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const params = await searchParams;
  const q = params.q?.trim() || null;
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);

  const world = params.world === "1";
  const { county, nation, name: placeName } = placeOf(params);
  const at = county ? { county: county.slug } : nation ? { nation } : null;
  const where: Prisma.CompanyWhereInput = {
    ...(q ? { name: { contains: q, mode: "insensitive" } } : {}),
    ...(world ? {} : LISTED_EMPLOYER),
    ...(at && !world ? { locations: { some: at } } : {}),
  };
  const pageHref = (n: number) =>
    `/companies?${new URLSearchParams({
      ...(q ? { q } : {}), ...(world ? { world: "1" } : county ? { county: county.slug } : nation ? { nation } : {}), page: String(n),
    })}`;

  const [companies, total] = await Promise.all([
    prisma.company.findMany({
      where,
      orderBy: [{ jobCount: "desc" }, { name: "asc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.company.count({ where }),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <SiteHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10">
        <header className="mb-6">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            {world ? "Companies hiring worldwide" : `Companies hiring in ${placeName}`}
          </h1>
          <p className="mt-2 text-sm text-foreground/60">
            {total.toLocaleString("en-GB")} {total === 1 ? "employer" : "employers"}. Recruitment agencies are left out of the UK list.
          </p>
        </header>

        <form method="get" action="/companies" className="mb-6 flex max-w-3xl flex-col gap-2 sm:flex-row">
          <input
            type="search"
            name="q"
            defaultValue={q ?? ""}
            placeholder="Company name"
            aria-label="Company name"
            className="w-full rounded-md border border-foreground/15 bg-background px-3 py-2 text-sm outline-none focus:border-foreground/40"
          />
          <select
            name="county"
            defaultValue={county?.slug ?? ""}
            aria-label="County or area"
            className="rounded-md border border-foreground/15 bg-background px-3 py-2 text-sm"
          >
            <option value="">All of the UK</option>
            {(Object.keys(NATIONS) as Nation[]).map((n) => (
              <optgroup key={n} label={NATIONS[n]}>
                {COUNTIES.filter((c) => c.nation === n).map((c) => (
                  <option key={c.slug} value={c.slug}>{c.name}</option>
                ))}
              </optgroup>
            ))}
          </select>
          <button type="submit" className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background">
            Search
          </button>
        </form>
        <nav aria-label="Area" className="mb-6 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {[
            { href: "/companies", label: "All of the UK", on: !world && !at },
            ...(Object.keys(NATIONS) as Nation[]).map((n) => ({
              href: `/companies?nation=${n}`, label: NATIONS[n], on: !world && (nation === n || county?.nation === n),
            })),
            { href: "/companies?world=1", label: "Worldwide", on: world },
          ].map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={l.on ? "page" : undefined}
              className={l.on ? "font-semibold underline underline-offset-4" : "text-foreground/70 hover:text-foreground"}
            >
              {l.label}
            </Link>
          ))}
        </nav>

        {companies.length === 0 ? (
          <p className="rounded-xl border border-dashed border-foreground/15 p-8 text-center text-sm text-foreground/50">
            {q ? `No companies match “${q}”.` : "We don't have any companies here yet."}
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {companies.map((c) => (
              <li key={c.id} className="min-w-0">
                <Link
                  href={`/company/${c.slug}`}
                  className="flex h-full items-center gap-3 rounded-xl border border-foreground/10 bg-background p-4 transition-colors hover:border-foreground/30"
                >
                  <div className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-foreground/10 bg-muted">
                    {c.logoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={c.logoUrl} alt="" loading="lazy" className="max-h-9 max-w-9 object-contain" />
                    ) : (
                      <InitialsAvatar name={c.name} className="size-full" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{c.name}</div>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-foreground/55">
                      <span>{c.jobCount === 0 ? "No jobs listed yet" : `${c.jobCount} ${c.jobCount === 1 ? "job" : "jobs"}`}</span>
                      {world && c.countryCodes.length > 0 ? (
                        <span className="truncate" aria-hidden>
                          {c.countryCodes.slice(0, 4).map(flagEmoji).join(" ")}
                        </span>
                      ) : null}
                      {c.hasDirect ? <span className="text-emerald-600 dark:text-emerald-400">· direct</span> : null}
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}

        {totalPages > 1 ? (
          <nav className="mt-8 flex items-center justify-center gap-3 text-sm">
            {page > 1 ? (
              <Link
                href={pageHref(page - 1)}
                className="rounded-md border border-foreground/15 px-3 py-1.5 hover:border-foreground/40"
              >
                ← Prev
              </Link>
            ) : null}
            <span className="text-foreground/50">Page {page} of {totalPages}</span>
            {page < totalPages ? (
              <Link
                href={pageHref(page + 1)}
                className="rounded-md border border-foreground/15 px-3 py-1.5 hover:border-foreground/40"
              >
                Next →
              </Link>
            ) : null}
          </nav>
        ) : null}
      </main>
      <SiteFooter />
    </div>
  );
}
