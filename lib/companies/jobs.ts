/** Import jobs from each UK employer's own website or hiring system. */
import { prisma } from "@/lib/db";
import { importJobs } from "@/lib/sources/pipeline";
import { COMPANY_SITE, readCompanyJobs, readJobPage, toJob } from "./feeds";
import { LISTED_EMPLOYER } from "./industries";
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
  const queue = [...companies];
  const one = async (c: (typeof companies)[number]) => {
    stats.companies++;
    // Greenhouse, Lever, Ashby, SmartRecruiters and Workday have their own importers.
    if (!c.careersUrl || isAgencyName(c.name) || detectPlatform(c.careersUrl)?.board) {
      if (save) await prisma.company.update({ where: { id: c.id }, data: { jobsCheckedAt: new Date() } });
      return log(`${c.name}: skipped`);
    }
    const start = new Date();
    const result = await readCompanyJobs(c.careersUrl, c.website, c.jobsFeed);
    if (result.feed === null) {
      stats.noFeed++;
      log(`${c.name}: ${result.reason}`);
      // One bad day doesn't lose a feed that worked; try again next time.
      if (save) await prisma.company.update({ where: { id: c.id }, data: { jobsCheckedAt: start } });
      return;
    }
    const jobs = result.postings.flatMap((p) => toJob(p, c) ?? []);
    if (jobs.length > 0) stats.withJobs++;
    stats.jobs += jobs.length;
    log(`${c.name}: ${jobs.length} of ${result.postings.length} jobs from ${result.feed}`);
    if (!save) return;
    await importJobs(COMPANY_SITE, jobs);
    await prisma.company.update({ where: { id: c.id }, data: { jobsFeed: result.complete || jobs.length > 0 ? result.feed : null, jobsCheckedAt: start } });

    // Close what the company no longer lists. A careers page may show only its
    // newest jobs, so there we open each missing job before closing it.
    const missing = await prisma.job.findMany({
      where: { source: COMPANY_SITE, sourceId: { startsWith: `${c.id}:` }, isActive: true, lastSeenAt: { lt: start } },
      select: { id: true, applyUrl: true },
      take: 60,
    });
    for (const job of missing) {
      if (!result.complete) {
        const page = await readJobPage(job.applyUrl);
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
