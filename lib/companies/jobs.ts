/** Import jobs from each UK employer's own website or hiring system. */
import { prisma } from "@/lib/db";
import { importJobs } from "@/lib/sources/pipeline";
import { loadUkPlaces, postcodePoints, type UkPlaces } from "@/lib/uk/places";
import { COMPANY_SITE, dueAgain, perTown, readCompanyJobs, readJobPage, toJob, type Posting } from "./feeds";
import { LISTED_EMPLOYER } from "./industries";
import { POSTCODE_IN_TEXT, ukTown } from "./job-page";
import { isAgencyName } from "./names";
import { detectPlatform } from "./website";

const RETRY_DAYS = 30;

export interface CompanyJobsStats {
  companies: number;
  withJobs: number;
  jobs: number;
  closed: number;
  noFeed: number;
}

/** Jobs from ordinary pages, kept only when we know which UK town they are in. */
async function placed(postings: Posting[], places: UkPlaces): Promise<Posting[]> {
  const postcode = (p: Posting) => p.labelled?.location.toUpperCase().match(POSTCODE_IN_TEXT)?.slice(1).join("") ?? "";
  const points = await postcodePoints(postings.map(postcode)).catch(() => new Map<string, { lat: number; lng: number }>());
  return postings.flatMap((p) => {
    if (!p.labelled) return [p];
    const point = points.get(postcode(p));
    const town = ukTown(p.labelled.location, places) ?? (point ? places.nearest(point.lat, point.lng)?.town : null);
    return town ? [{ ...p, node: { ...p.node, jobLocation: { address: { addressLocality: town, addressCountry: "GB" } } } }] : [];
  });
}

/** Companies with a known feed are read daily, the rest looked at monthly. */
export async function importCompanyJobs(limit: number, { save = true, slug = undefined as string | undefined, log = (() => {}) as (line: string) => void } = {}) {
  const ago = (days: number) => new Date(Date.now() - days * 864e5);
  const companies = await prisma.company.findMany({
    where: slug
      ? { slug }
      : {
          ...LISTED_EMPLOYER,
          careersUrl: { not: null },
          AND: { OR: [{ jobsCheckedAt: null }, { jobsFeed: { not: null }, jobsCheckedAt: { lt: ago(0.8) } }, { jobsCheckedAt: { lt: ago(RETRY_DAYS) } }] },
        },
    // Keep what we already list up to date before looking for more.
    orderBy: [{ jobsFeed: { sort: "asc", nulls: "last" } }, { jobsCheckedAt: { sort: "asc", nulls: "first" } }, { jobCount: "desc" }],
    take: limit,
    select: { id: true, name: true, website: true, careersUrl: true, jobsFeed: true },
  });
  const stats: CompanyJobsStats = { companies: 0, withJobs: 0, jobs: 0, closed: 0, noFeed: 0 };
  let places: UkPlaces | undefined;
  const queue = [...companies];
  const one = async (c: (typeof companies)[number]) => {
    stats.companies++;
    // Greenhouse, Lever, Ashby, SmartRecruiters and Workday have their own importers.
    if (!c.careersUrl || isAgencyName(c.name) || detectPlatform(c.careersUrl)?.board) {
      if (save) await prisma.company.update({ where: { id: c.id }, data: { jobsCheckedAt: new Date() } });
      return log(`${c.name}: skipped`);
    }
    const start = new Date();
    const mine = { source: COMPANY_SITE, sourceId: { startsWith: `${c.id}:` }, isActive: true };
    const have = await prisma.job.findMany({ where: mine, select: { id: true, sourceId: true, closingDate: true } });
    const urlOf = (j: { sourceId: string }) => j.sourceId.slice(c.id.length + 1);
    // Saved with tags showing in the text, or without a country: read these first.
    const faulty = await prisma.job.findMany({ where: { ...mine, OR: [{ descriptionHtml: { contains: "&lt;/" } }, { countryCode: "ZZ" }] }, select: { sourceId: true } });
    const again = new Set([...faulty, ...have.filter((j) => dueAgain(j.id))].map(urlOf));
    const result = await readCompanyJobs({ ...c, careersUrl: c.careersUrl }, c.jobsFeed, new Set(have.map(urlOf)), [...again]);
    if (result.feed === null) {
      stats.noFeed++;
      log(`${c.name}: ${result.reason}`);
      // One bad day doesn't lose a feed that worked; try again next time.
      if (save) await prisma.company.update({ where: { id: c.id }, data: { jobsCheckedAt: start } });
      return;
    }
    if (result.postings.some((p) => p.labelled)) result.postings = await placed(result.postings, (places ??= await loadUkPlaces()));
    const jobs = perTown(result.postings.flatMap((p) => toJob(p, c) ?? []));
    if (jobs.length > 0) stats.withJobs++;
    stats.jobs += jobs.length;
    log(`${c.name}: ${jobs.length} of ${result.postings.length} jobs from ${result.feed}`);
    if (!save) return;
    await importJobs(COMPANY_SITE, jobs);
    await prisma.company.update({ where: { id: c.id }, data: { jobsFeed: !result.listed || jobs.length > 0 || have.length > 0 ? result.feed : null, jobsCheckedAt: start } });

    // Close what the company no longer lists. A careers page may not list every
    // job, so there we open a missing one before closing it.
    const ended = (j: { closingDate: Date | null }) => j.closingDate !== null && j.closingDate.getTime() < Date.now() - 864e5;
    if (result.listed) {
      const still = have.filter((j) => result.listed!.has(urlOf(j)) && !ended(j)).map((j) => j.id);
      await prisma.job.updateMany({ where: { id: { in: still } }, data: { lastSeenAt: new Date() } });
    }
    const missing = await prisma.job.findMany({ where: { ...mine, lastSeenAt: { lt: start } }, select: { id: true, sourceId: true, closingDate: true }, orderBy: { lastSeenAt: "asc" }, take: result.listed ? 40 : undefined });
    for (const job of missing) {
      if (result.listed && !ended(job)) {
        const page = await readJobPage(urlOf(job));
        if (page === "failed") continue;
        if (page !== "gone") {
          await prisma.job.update({ where: { id: job.id }, data: { lastSeenAt: new Date() } });
          continue;
        }
      }
      await prisma.job.update({ where: { id: job.id }, data: { isActive: false } });
      stats.closed++;
    }
  };
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let c = queue.shift(); c; c = queue.shift()) await one(c).catch((error) => log(`${c!.name}: failed, ${error instanceof Error ? error.message : error}`));
    }),
  );
  return stats;
}
