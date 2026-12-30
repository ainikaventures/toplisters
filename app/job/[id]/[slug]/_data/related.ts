import "server-only";
import { prisma } from "@/lib/db";
import type { Job, Prisma } from "@/lib/generated/prisma/client";
import { hasCategory } from "@/lib/format";

/** Same kind of job in the same country first; other jobs of that kind fill the rest. */
export async function fetchSimilarJobs(job: Job, take = 8): Promise<Job[]> {
  if (!hasCategory(job.category)) return [];
  const find = (where: Prisma.JobWhereInput, n: number) =>
    prisma.job.findMany({
      where: { isActive: true, category: job.category, id: { not: job.id }, ...where },
      orderBy: { postedDate: "desc" },
      take: n,
    });
  const near = await find({ countryCode: job.countryCode }, take);
  return near.length === take ? near : [...near, ...(await find({ countryCode: { not: job.countryCode } }, take - near.length))];
}
