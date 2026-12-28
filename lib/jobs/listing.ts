import { prisma } from "@/lib/db";
import { Prisma, type Job } from "@/lib/generated/prisma/client";
import { normalizeCompany } from "@/lib/companies/normalize";
import { loadListed, onePerGroup, type ListedJob } from "./repeats";

export const NEWEST = Prisma.sql`is_featured DESC, posted_date DESC, id DESC`;

/** Keep at most `max` per company; the overflow only fills otherwise empty slots. */
export function capPerCompany<T extends { companyName: string }>(jobs: T[], max: number, take: number): T[] {
  const used = new Map<string, number>();
  const kept: T[] = [];
  const extra: T[] = [];
  for (const j of jobs) {
    const key = normalizeCompany(j.companyName) || j.companyName;
    const n = used.get(key) ?? 0;
    used.set(key, n + 1);
    (n < max ? kept : extra).push(j);
  }
  return [...kept, ...extra].slice(0, take);
}

/** One card per repeated job. `filters` uses bare column names of `jobs`. */
export async function listJobs(args: {
  filters: Prisma.Sql;
  order?: Prisma.Sql;
  take: number;
  skip?: number;
  maxPerCompany?: number;
}): Promise<ListedJob[]> {
  const { filters, order = NEWEST, take, skip = 0, maxPerCompany } = args;
  const rows = await prisma.$queryRaw<{ id: string; companyName: string }[]>`
    SELECT id, company_name AS "companyName" FROM jobs
    WHERE ${onePerGroup(filters)}
    ORDER BY ${order}
    LIMIT ${maxPerCompany ? take * 8 : take} OFFSET ${skip}`;
  const picked = maxPerCompany ? capPerCompany(rows, maxPerCompany, take) : rows;
  return loadListed(picked.map((r) => r.id));
}

export async function countListed(filters: Prisma.Sql): Promise<number> {
  const rows = await prisma.$queryRaw<{ n: number }[]>`
    SELECT COUNT(*)::int AS n FROM (
      SELECT DISTINCT COALESCE(group_id, id) FROM jobs WHERE ${filters}) g`;
  return rows[0]?.n ?? 0;
}

/** The other places the same job is open, for links on the job page. */
export function otherLocations(job: Job): Promise<Pick<Job, "id" | "title" | "city" | "countryCode">[]> {
  if (!job.groupId) return Promise.resolve([]);
  return prisma.job.findMany({
    where: {
      groupId: job.groupId,
      isActive: true,
      id: { not: job.id },
      city: { not: null },
      ...(job.city ? { NOT: { city: job.city } } : {}),
    },
    distinct: ["city"],
    orderBy: [{ city: "asc" }, { postedDate: "desc" }],
    select: { id: true, title: true, city: true, countryCode: true },
  });
}
