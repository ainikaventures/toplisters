import { prisma } from "@/lib/db";
import { Prisma, type Job } from "@/lib/generated/prisma/client";
import { capPerCompany } from "@/lib/classify/repeats";
import { loadListed, onePerGroup, type ListedJob } from "./repeats";

export const NEWEST = Prisma.sql`is_featured DESC, posted_date DESC, id DESC`;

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
      SELECT DISTINCT COALESCE(group_id, id), is_active FROM jobs WHERE ${filters}) g`;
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
