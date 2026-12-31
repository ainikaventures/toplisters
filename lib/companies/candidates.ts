/**
 * Employers from the Home Office register of licensed sponsors. Most are small
 * firms with nothing for a job seeker to see, so they wait in their own table
 * and get a public profile only once their website has a careers page.
 */
import { prisma } from "@/lib/db";
import { saveAtsSource } from "@/lib/sources/ats-registry";
import { fetchRegisterRows } from "@/lib/sponsors/register";
import { loadUkPlaces } from "@/lib/uk/places";
import { displayName, isTheirSite, shorterAddresses, sponsorCandidates } from "./candidate-rules";
import { companySlugs, saveLocations } from "./store";
import { findWebsite } from "./website";

export const SPONSOR_REGISTER = "sponsor_register";
const RECHECK_DAYS = 180;

/** Add new names from the register to the waiting list. */
export async function loadSponsorCandidates({ save = true } = {}) {
  const found = sponsorCandidates(await fetchRegisterRows());
  let added = 0;
  if (save)
    for (let i = 0; i < found.length; i += 5000)
      added += (await prisma.employerCandidate.createMany({ data: found.slice(i, i + 5000), skipDuplicates: true })).count;
  return { onRegister: found.length, added };
}

/** Look for the careers pages of waiting employers, the likeliest first. */
export async function checkCandidates(limit: number, { save = true, log = console.log as (line: string) => void } = {}) {
  const stats = { candidates: 0, websites: 0, listed: 0, boards: 0 };
  if (limit <= 0) return stats;
  // Those we already show are checked by findWebsites().
  const queue = await prisma.$queryRaw<
    { key: string; name: string; legalName: string; town: string | null; routes: string[]; companyNumber: string | null; registeredName: string | null; registeredStatus: string | null; sicCodes: string[]; industry: string | null }[]
  >`
    SELECT key, name, legal_name AS "legalName", town, routes, company_number AS "companyNumber", registered_name AS "registeredName",
      registered_status AS "registeredStatus", sic_codes AS "sicCodes", industry
    FROM employer_candidates e
    WHERE priority >= 0
      AND (website_checked_at IS NULL OR (website_checked_at < now() - make_interval(days => ${RECHECK_DAYS}) AND outcome <> 'listed'))
      AND NOT EXISTS (SELECT 1 FROM companies c WHERE c.normalized_name = e.key AND c.uk_employer)
    ORDER BY website_checked_at NULLS FIRST, priority DESC, key
    LIMIT ${limit}`;
  if (queue.length === 0) return stats;
  const [known, places] = await Promise.all([companySlugs(), loadUkPlaces()]);

  const one = async (c: (typeof queue)[number]) => {
    const hit = await findWebsite(c.name, shorterAddresses(c.name)).catch(() => null);
    const theirs = hit !== null && isTheirSite(c, hit.website, hit.numbers);
    const outcome = !hit ? "no_website" : !theirs ? "not_theirs" : hit.careersUrl ? "listed" : "no_careers";
    stats.candidates++;
    if (theirs) stats.websites++;
    log(`${c.name} → ${outcome}${hit ? ` · ${[hit.website, hit.careersUrl, hit.platform?.name].filter(Boolean).join(" · ")}` : ""}`);
    const slug = outcome === "listed" ? known.slugFor(c.key) : null;
    if (slug && hit) {
      stats.listed++;
      if (hit.platform?.board) stats.boards++;
    }
    if (!save) return;
    if (slug && hit) {
      const now = new Date();
      const data = {
        ukEmployer: true,
        website: hit.website, careersUrl: hit.careersUrl, hiringPlatform: hit.platform?.name ?? null, siteNumbers: hit.numbers, websiteCheckedAt: now,
        licensedSponsor: true, sponsorRoutes: c.routes,
        companyNumber: c.companyNumber, legalName: c.registeredName, registeredStatus: c.registeredStatus, sicCodes: c.sicCodes, industry: c.industry, registryCheckedAt: now,
      };
      const existing = known.byKey.get(c.key);
      const { id } = await prisma.company.upsert({
        where: { slug },
        create: { ...data, slug, name: displayName(c.name, hit.titles), normalizedName: c.key, companyNames: [displayName(c.name, hit.titles)], foundVia: [SPONSOR_REGISTER] },
        update: { ...data, foundVia: [...new Set([...(existing?.foundVia ?? []), SPONSOR_REGISTER])].sort() },
        select: { id: true, name: true },
      });
      const place = c.town ? places.named(c.town) : null;
      if (place) await saveLocations([{ companyId: id, place }]);
      if (hit.platform?.board) await saveAtsSource({ ...hit.platform.board, companyName: displayName(c.name, hit.titles), normalizedName: c.key, confidence: "verified" });
    }
    await prisma.employerCandidate.update({ where: { key: c.key }, data: { website: theirs ? hit.website : null, outcome, websiteCheckedAt: new Date() } });
  };
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let c = queue.shift(); c; c = queue.shift()) await one(c).catch((error) => log(`${c!.name}: failed, ${error instanceof Error ? error.message : error}`));
    }),
  );
  return stats;
}
