import { prisma } from "@/lib/db";
import { sourceType } from "@/lib/api/sources";
import { loadUkPlaces } from "@/lib/uk/places";
import { companyKey, isAgencyName } from "./names";
import { companySlugs, saveLocations, type FoundLocation } from "./store";

/**
 * Rebuild the company directory from active jobs — one row per employer, with
 * their locations, logo, categories and open-role count. Groups raw company
 * names by companyKey() (so "Freshworks" / "Freshworks Inc" merge) and picks the
 * most common display name. Companies with no active jobs are removed, except UK
 * employers, whose profiles stay with a job count of 0.
 */

interface Agg {
  names: Map<string, number>;
  domain: string | null;
  logoUrl: string | null;
  countryCodes: Set<string>;
  cities: Set<string>;
  categories: Map<string, number>;
  hasDirect: boolean;
  visaFriendly: boolean;
  jobCount: number;
  lastJobAt: Date | null;
  sources: Set<string>;
  uk: Map<string, FoundLocation>;
}

export interface CompanyRebuildStats {
  jobs: number;
  companies: number;
  pruned: number;
}

export async function rebuildCompanies(): Promise<CompanyRebuildStats> {
  const jobs = await prisma.job.findMany({
    where: { isActive: true },
    select: {
      companyName: true,
      companyDomain: true,
      companyLogoUrl: true,
      countryCode: true,
      city: true,
      lat: true,
      lng: true,
      category: true,
      source: true,
      lastSeenAt: true,
      postedDate: true,
      visaSponsorship: true,
      visaEvidence: true,
    },
  });

  const places = await loadUkPlaces();
  const groups = new Map<string, Agg>();
  for (const j of jobs) {
    const key = companyKey(j.companyName);
    if (!key) continue;
    let g = groups.get(key);
    if (!g) {
      g = {
        names: new Map(),
        domain: null,
        logoUrl: null,
        countryCodes: new Set(),
        cities: new Set(),
        categories: new Map(),
        hasDirect: false,
        visaFriendly: false,
        jobCount: 0,
        lastJobAt: null,
        sources: new Set(),
        uk: new Map(),
      };
      groups.set(key, g);
    }
    g.names.set(j.companyName, (g.names.get(j.companyName) ?? 0) + 1);
    if (!g.domain && j.companyDomain) g.domain = j.companyDomain;
    if (!g.logoUrl && j.companyLogoUrl) g.logoUrl = j.companyLogoUrl;
    if (j.countryCode && j.countryCode !== "ZZ") g.countryCodes.add(j.countryCode);
    if (j.city) g.cities.add(j.city);
    if (j.countryCode === "GB") {
      g.sources.add(j.source);
      const place = j.city ? places.named(j.city, j) : null;
      if (place) g.uk.set(`${place.county.slug}/${place.town}`, { county: place.county, town: place.town });
    }
    if (j.category) g.categories.set(j.category, (g.categories.get(j.category) ?? 0) + 1);
    if (sourceType(j.source) === "direct") g.hasDirect = true;
    // Only when an advert offers sponsorship; a licence alone isn't an offer.
    if (j.visaSponsorship === true && j.visaEvidence) g.visaFriendly = true;
    g.jobCount++;
    const when = j.lastSeenAt ?? j.postedDate;
    if (when && (!g.lastJobAt || when > g.lastJobAt)) g.lastJobAt = when;
  }

  const topKeys = (m: Map<string, number>, n: number): string[] =>
    [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);

  // Mark-and-sweep prune: capture the run start, upsert every current company
  // (which stamps @updatedAt), then delete rows untouched this run. Avoids
  // passing thousands of slugs to `notIn` (Postgres bind-parameter limit → P2029).
  const runStart = new Date();
  const known = await companySlugs();
  const locations: { companyId: string; place: FoundLocation }[] = [];
  let companies = 0;
  for (const [key, g] of groups) {
    const name = topKeys(g.names, 1)[0] ?? key;
    const slug = known.slugFor(key);
    if (!slug) continue;
    const existing = known.byKey.get(key);
    const ukEmployer = existing?.ukEmployer || (g.sources.size > 0 && !isAgencyName(name));

    const data = {
      name,
      normalizedName: key,
      companyNames: [...g.names.keys()],
      // Keep what we knew when this run has nothing newer.
      domain: g.domain ?? undefined,
      logoUrl: g.logoUrl ?? undefined,
      jobCount: g.jobCount,
      countryCodes: [...g.countryCodes].sort(),
      cities: [...g.cities].slice(0, 40),
      categories: topKeys(g.categories, 6),
      hasDirect: g.hasDirect,
      visaFriendly: g.visaFriendly,
      lastJobAt: g.lastJobAt,
      ukEmployer,
      foundVia: [...new Set([...(existing?.foundVia ?? []), ...g.sources])].sort(),
    };
    const { id } = await prisma.company.upsert({
      where: { slug },
      create: { slug, ...data },
      update: data,
      select: { id: true },
    });
    if (ukEmployer) for (const place of g.uk.values()) locations.push({ companyId: id, place });
    companies++;
  }

  await saveLocations(locations);
  await prisma.company.updateMany({
    where: { updatedAt: { lt: runStart }, ukEmployer: true, jobCount: { gt: 0 } },
    data: { jobCount: 0, hasDirect: false, visaFriendly: false },
  });
  const pruned = await prisma.company.deleteMany({ where: { updatedAt: { lt: runStart }, ukEmployer: false } });
  return { jobs: jobs.length, companies, pruned: pruned.count };
}
