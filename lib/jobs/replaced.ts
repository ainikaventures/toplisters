/**
 * Once a company's own jobs are in, copies of its jobs from aggregators and job
 * boards are hidden, country by country. Nothing is deleted: a copy comes back by
 * itself if the company's own jobs stop arriving, and `company-jobs -- show`
 * brings back every one.
 */
import { prisma } from "@/lib/db";
import { companyKey } from "@/lib/companies/names";
import { coveredCountries, OWN_SOURCES, type JobCount } from "./replaced-rules";

const SHOW_IF_SEEN_WITHIN_DAYS = 30;

/** Company key → countries where its own jobs replace copies. */
export async function loadReplaced(): Promise<Map<string, Set<string>>> {
  const rows = await prisma.company.findMany({ where: { ownJobsIn: { isEmpty: false } }, select: { normalizedName: true, ownJobsIn: true } });
  return new Map(rows.map((r) => [r.normalizedName, new Set(r.ownJobsIn)]));
}

export interface ReplaceStats {
  companies: number;
  hidden: number;
  shown: number;
  /** Own jobs are far fewer than the copies, so the copies stay for now. */
  heldBack: { company: string; country: string; own: number; copies: number }[];
}

/** Work out which companies are covered, then hide and show copies to match. */
export async function replaceCopies({ save = true } = {}): Promise<ReplaceStats> {
  const groups = await prisma.job.groupBy({
    by: ["companyName", "countryCode", "source"],
    where: { isUserSubmitted: false, OR: [{ isActive: true }, { isReplaced: true }] },
    _count: true,
  });
  const byKey = new Map<string, { names: Set<string>; counts: JobCount[] }>();
  for (const g of groups) {
    const key = companyKey(g.companyName);
    const c = byKey.get(key) ?? { names: new Set<string>(), counts: [] };
    byKey.set(key, c);
    c.names.add(g.companyName);
    c.counts.push({ source: g.source, country: g.countryCode, count: g._count });
  }

  const stats: ReplaceStats = { companies: 0, hidden: 0, shown: 0, heldBack: [] };
  const recent = new Date(Date.now() - SHOW_IF_SEEN_WITHIN_DAYS * 864e5);
  const companies = await prisma.company.findMany({ select: { id: true, name: true, normalizedName: true, ownJobsIn: true } });
  for (const c of companies) {
    const jobs = byKey.get(c.normalizedName);
    const { covered, heldBack } = coveredCountries(jobs?.counts ?? []);
    stats.heldBack.push(...heldBack.map((h) => ({ company: c.name, ...h })));
    if (covered.length === 0 && c.ownJobsIn.length === 0) continue;
    if (covered.length > 0) stats.companies++;
    const copies = { companyName: { in: [...(jobs?.names ?? [])] }, isUserSubmitted: false, source: { notIn: OWN_SOURCES } };
    const hide = { ...copies, isActive: true, countryCode: { in: covered } };
    const show = { ...copies, isReplaced: true, countryCode: { notIn: covered }, lastSeenAt: { gte: recent } };
    if (!save) {
      stats.hidden += await prisma.job.count({ where: hide });
      stats.shown += await prisma.job.count({ where: show });
      continue;
    }
    if (covered.join() !== c.ownJobsIn.join()) await prisma.company.update({ where: { id: c.id }, data: { ownJobsIn: covered } });
    stats.hidden += (await prisma.job.updateMany({ where: hide, data: { isActive: false, isReplaced: true } })).count;
    stats.shown += (await prisma.job.updateMany({ where: show, data: { isActive: true, isReplaced: false } })).count;
  }
  return stats;
}

/** Undo: show every hidden copy that was still advertised recently. */
export async function showCopies(): Promise<{ shown: number }> {
  await prisma.company.updateMany({ where: { ownJobsIn: { isEmpty: false } }, data: { ownJobsIn: [] } });
  const recent = new Date(Date.now() - SHOW_IF_SEEN_WITHIN_DAYS * 864e5);
  const { count } = await prisma.job.updateMany({ where: { isReplaced: true, lastSeenAt: { gte: recent } }, data: { isActive: true, isReplaced: false } });
  await prisma.job.updateMany({ where: { isReplaced: true }, data: { isReplaced: false } });
  return { shown: count };
}
