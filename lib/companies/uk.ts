/**
 * UK company profiles. Aggregators tell us who is hiring and where; the
 * company's own website then gives the careers page and hiring system, and any
 * system we can read is added to the registry so its jobs come in directly.
 */
import { prisma } from "@/lib/db";
import { saveAtsSource } from "@/lib/sources/ats-registry";
import { buildSponsorIndex, matchEmployer } from "@/lib/sponsors/match";
import { fetchRegisterRows } from "@/lib/sponsors/register";
import { loadUkPlaces, postcodePoints } from "@/lib/uk/places";
import { namesOf } from "./candidate-rules";
import { companyKey, isAgencyName } from "./names";
import { companySlugs, saveLocations, type FoundLocation } from "./store";
import { findWebsite } from "./website";

interface ReedJob {
  employerName?: string;
  locationName?: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Ask Reed for direct employers around the main town of every county. Live jobs
 * from the other aggregators are covered by rebuildCompanies().
 */
export async function findOnReed(pages: number, log: (line: string) => void = () => {}) {
  const key = process.env.REED_API_KEY;
  if (!key) throw new Error("REED_API_KEY is not set");
  const places = await loadUkPlaces();
  const found = new Map<string, { name: string; at: Map<string, FoundLocation> }>();
  const jobs: ReedJob[] = [];
  let failed = 0;
  for (const main of places.mainTowns()) {
    for (let page = 0; page < pages; page++) {
      const query = new URLSearchParams({
        locationName: main.town, distanceFromLocation: "20", postedByDirectEmployer: "true",
        resultsToTake: "100", resultsToSkip: String(page * 100),
      });
      const res = await fetch(`https://www.reed.co.uk/api/1.0/search?${query}`, {
        headers: { Authorization: `Basic ${Buffer.from(`${key}:`).toString("base64")}` },
        signal: AbortSignal.timeout(20_000),
      }).catch(() => null);
      if (!res?.ok) {
        failed++;
        log(`Reed failed for ${main.town}: ${res?.status ?? "no answer"}`);
        break;
      }
      const results = ((await res.json()) as { results?: ReedJob[] }).results ?? [];
      jobs.push(...results);
      await sleep(250);
      if (results.length < 100) break;
    }
  }

  const compact = (s: string) => s.replace(/\s+/g, "").toUpperCase();
  const points = await postcodePoints(jobs.map((j) => j.locationName ?? ""));
  for (const { employerName, locationName } of jobs) {
    const name = employerName?.trim();
    if (!name || isAgencyName(name)) continue;
    const id = companyKey(name);
    if (!id) continue;
    const company = found.get(id) ?? { name, at: new Map<string, FoundLocation>() };
    found.set(id, company);
    const point = points.get(compact(locationName ?? ""));
    const place = point ? places.nearest(point.lat, point.lng) : places.named(locationName ?? "");
    if (place) company.at.set(`${place.county.slug}/${place.town}`, { county: place.county, town: place.town });
  }
  return { jobs: jobs.length, failed, found };
}

export async function saveFound(found: Awaited<ReturnType<typeof findOnReed>>["found"], via: string) {
  const known = await companySlugs();
  const locations: { companyId: string; place: FoundLocation }[] = [];
  let added = 0;
  for (const [key, { name, at }] of found) {
    const slug = known.slugFor(key);
    if (!slug) continue;
    const existing = known.byKey.get(key);
    const { id } = await prisma.company.upsert({
      where: { slug },
      create: { slug, name, normalizedName: key, companyNames: [name], ukEmployer: true, foundVia: [via] },
      update: { ukEmployer: true, foundVia: [...new Set([...(existing?.foundVia ?? []), via])].sort() },
      select: { id: true },
    });
    if (!existing) added++;
    for (const place of at.values()) locations.push({ companyId: id, place });
  }
  return { companies: found.size, added, locations: await saveLocations(locations) };
}

const RECHECK_DAYS = 60;

/** Look for the website of companies not checked yet, those with most jobs first. */
export async function findWebsites(limit: number, { save = true, log = console.log as (line: string) => void } = {}) {
  const companies = await prisma.company.findMany({
    where: {
      ukEmployer: true,
      OR: [{ websiteCheckedAt: null }, { websiteCheckedAt: { lt: new Date(Date.now() - RECHECK_DAYS * 864e5) } }],
    },
    orderBy: [{ websiteCheckedAt: { sort: "asc", nulls: "first" } }, { jobCount: "desc" }, { name: "asc" }],
    take: limit,
  });
  const stats = { checked: 0, websites: 0, careers: 0, platforms: 0, boards: 0 };
  const queue = [...companies];
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let c = queue.shift(); c; c = queue.shift()) {
        const hit = await findWebsite(c.name, c.website ? new URL(c.website).hostname : c.domain).catch(() => null);
        stats.checked++;
        if (hit) stats.websites++;
        if (hit?.careersUrl) stats.careers++;
        if (hit?.platform) stats.platforms++;
        const board = hit?.platform?.board;
        if (board) stats.boards++;
        log(`${c.name} → ${hit ? [hit.website, hit.careersUrl, hit.platform?.name, board?.slug].filter(Boolean).join(" · ") : "not found"}`);
        if (!save) continue;
        await prisma.company.update({
          where: { id: c.id },
          data: {
            websiteCheckedAt: new Date(),
            // A site that is down today keeps what we found before.
            ...(hit ? { website: hit.website, careersUrl: hit.careersUrl, hiringPlatform: hit.platform?.name ?? null, siteNumbers: hit.numbers } : {}),
          },
        });
        if (board) await saveAtsSource({ ...board, companyName: c.name, normalizedName: c.normalizedName, confidence: "verified" });
      }
    }),
  );
  return stats;
}

/** Mark companies on the Home Office register of licensed sponsors. Only exact
 *  name matches count; a similar name could be another company. */
export async function markSponsors() {
  const index = buildSponsorIndex(
    // "Acme Ltd T/A Bright Homes" is listed under both names.
    (await fetchRegisterRows()).flatMap((r) => [...new Set(Object.values(namesOf(r.name)))].map((name) => ({ ...r, name }))),
  );
  const companies = await prisma.company.findMany({ where: { ukEmployer: true }, select: { id: true, name: true, licensedSponsor: true } });
  let licensed = 0;
  for (const c of companies) {
    const match = matchEmployer(index, c.name);
    const exact = match.confidence === "high";
    if (exact) licensed++;
    // A near match is left as unknown.
    const value = exact ? true : match.licensed ? null : false;
    if (value !== c.licensedSponsor || exact)
      await prisma.company.update({ where: { id: c.id }, data: { licensedSponsor: value, sponsorRoutes: exact ? match.routes : [] } });
  }
  return { companies: companies.length, licensed };
}
