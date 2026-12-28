import { prisma } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import {
  answering,
  archiveReason,
  DAY,
  ERASE_AFTER_DAYS,
  isSteady,
  nextHealth,
  NO_ARCHIVE_SOURCES,
  unusuallyLarge,
  type ArchiveReason,
} from "./archive-rules";

const PAGE = 5000;

/**
 * Call after every job in a fetch is saved. Counts a miss for jobs that a
 * company's full board no longer lists. Boards that failed or came back empty
 * are not in `boards`, so their jobs are left alone.
 */
export async function recordFetch(source: string, fetched: number, boards: Map<string, string[]> | undefined, now: Date) {
  if (fetched === 0) return;
  const health = nextHealth(await prisma.feedHealth.findUnique({ where: { source } }), now);
  await prisma.feedHealth.upsert({ where: { source }, create: { source, ...health }, update: health });

  for (const [board, ids] of boards ?? []) {
    if (ids.length === 0) continue;
    await prisma.$executeRaw`
      UPDATE jobs SET missed_fetches = missed_fetches + 1
      WHERE source = ${source} AND source_board = ${board} AND is_active
        AND last_seen_at < ${now} AND NOT (source_id = ANY(${ids}))`;
  }
}

export interface ArchivePlan {
  source: string;
  live: number;
  jobs: { id: string; reason: ArchiveReason }[];
}

/**
 * Live jobs that should be archived now, per source. `firstRun` is for the
 * hand-approved script only: there is no 30-day record of fetches yet, so a
 * source counts as steady if it is answering now.
 */
export async function planArchive(now: Date, { firstRun = false } = {}): Promise<ArchivePlan[]> {
  const steady = new Set(
    firstRun
      ? (await prisma.job.groupBy({ by: ["source"], _max: { lastSeenAt: true } }))
          .filter((s) => s._max.lastSeenAt && answering(s._max.lastSeenAt, now))
          .map((s) => s.source)
      : (await prisma.feedHealth.findMany()).filter((h) => isSteady(h, now)).map((h) => h.source),
  );
  const plans = new Map<string, ArchivePlan>();
  for (let cursor = ""; ; ) {
    const jobs = await prisma.job.findMany({
      where: { isActive: true, id: { gt: cursor } },
      orderBy: { id: "asc" },
      take: PAGE,
      select: {
        id: true, source: true, board: true, missedFetches: true, lastSeenAt: true,
        closingDate: true, isUserSubmitted: true, firstSeenAt: true, createdAt: true,
      },
    });
    if (jobs.length === 0) break;
    cursor = jobs[jobs.length - 1].id;
    for (const job of jobs) {
      const plan = plans.get(job.source) ?? { source: job.source, live: 0, jobs: [] };
      plans.set(job.source, plan);
      plan.live++;
      const reason = archiveReason(job, now, steady);
      if (reason) plan.jobs.push({ id: job.id, reason });
    }
  }
  return [...plans.values()];
}

/** Archive jobs. `onlyLive: false` also labels ones that are already hidden. */
export async function archive(jobs: ArchivePlan["jobs"], now: Date, { onlyLive = true } = {}): Promise<number> {
  const byReason = new Map<ArchiveReason, string[]>();
  for (const { id, reason } of jobs) {
    const ids = byReason.get(reason);
    if (ids) ids.push(id);
    else byReason.set(reason, [id]);
  }
  let n = 0;
  for (const [reason, ids] of byReason)
    for (let i = 0; i < ids.length; i += PAGE)
      n += (
        await prisma.job.updateMany({
          where: { id: { in: ids.slice(i, i + PAGE) }, ...(onlyLive ? { isActive: true } : {}) },
          data: { isActive: false, archivedAt: now, archiveReason: reason },
        })
      ).count;
  return n;
}

/**
 * Empty out archived jobs we may not keep. The bare row stays, so the same
 * advert can't come back later as if it were new.
 */
export async function eraseForbidden(now: Date): Promise<number> {
  const { count } = await prisma.job.updateMany({
    where: {
      isActive: false,
      source: { in: NO_ARCHIVE_SOURCES },
      archivedAt: { lt: new Date(now.getTime() - ERASE_AFTER_DAYS * DAY) },
      title: { not: "" },
    },
    data: {
      title: "", companyName: "", companyDomain: null, companyLogoUrl: null, locationText: "", region: null,
      city: null, lat: 0, lng: 0, applyUrl: "", descriptionHtml: "", descriptionText: "",
      salaryMin: null, salaryMax: null, salaryCurrency: null, salaryPeriod: null, salaryPeriodSource: null,
      salaryAnnualUsdMin: null, salaryAnnualUsdMax: null,
      legacySalaryMin: null, legacySalaryMax: null, legacySalaryCurrency: null, legacySalaryPeriod: null,
      visaSponsorship: null, visaConditional: false, visaEvidence: null,
      skills: [], benefits: [], repeatKey: null, groupId: null,
    },
  });
  return count;
}

export interface ArchiveStats {
  archived: number;
  erased: number;
  /** Sources left alone because too many of their jobs would have gone at once. */
  stopped: string[];
  waiting?: "first archive not approved yet";
}

/** The scheduled run. Does nothing until `npm run archive-jobs -- --apply` has
 *  been run once, because the first archive is large and needs approval. */
export async function runArchive(now = new Date()): Promise<ArchiveStats> {
  const stats: ArchiveStats = { archived: 0, erased: 0, stopped: [] };
  if (!(await prisma.job.findFirst({ where: { archivedAt: { not: null } }, select: { id: true } })))
    return { ...stats, waiting: "first archive not approved yet" };

  const blocked: string[] = [];
  for (const plan of await planArchive(now)) {
    if (unusuallyLarge(plan.jobs.length, plan.live)) {
      stats.stopped.push(plan.source);
      blocked.push(`${plan.source}: ${plan.jobs.length} of ${plan.live} live jobs`);
    } else stats.archived += await archive(plan.jobs, now);
  }
  stats.erased = await eraseForbidden(now);
  if (blocked.length) await alertStopped(blocked, now);
  return stats;
}

async function alertStopped(blocked: string[], now: Date) {
  console.error(`[archive] stopped, unusually large: ${blocked.join("; ")}`);
  const to = process.env.ADMIN_EMAIL ?? process.env.CONTACT_TO;
  // The task runs every 6 hours; one email a day is enough.
  if (!to || now.getUTCHours() >= 6) return;
  await sendEmail({
    to,
    subject: "Toplisters: archiving stopped, please check",
    html: `<p>These jobs were not archived because it is an unusually large share of the source:</p>
<ul>${blocked.map((b) => `<li>${b}</li>`).join("")}</ul>
<p>Preview them with <code>npm run archive-jobs</code>. If they look right, run <code>npm run archive-jobs -- --apply</code>.</p>`,
  });
}
