import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import { Prisma, type Job } from "@/lib/generated/prisma/client";
import { fingerprint, repeatKey, sameAdvert, type RepeatInput } from "@/lib/classify/repeats";

const MAX_GROUPS_COMPARED = 50;

/** Columns that place an imported advert in its group of repeats. */
export async function repeatColumns(
  job: RepeatInput,
  existing: Pick<Job, "id" | "repeatKey" | "groupId" | "descriptionText"> | null,
): Promise<{ repeatKey: string; groupId: string }> {
  const key = repeatKey(job);
  // Re-imported unchanged, which is nearly every row: nothing to look up.
  if (existing?.groupId && existing.repeatKey === key && existing.descriptionText === job.descriptionText) {
    return { repeatKey: key, groupId: existing.groupId };
  }
  const own = fingerprint(job);
  if (own) {
    const others = await prisma.$queryRaw<
      { group_id: string; description_text: string; city: string | null; location_text: string }[]
    >`
      SELECT DISTINCT ON (group_id) group_id, description_text, city, location_text
      FROM jobs
      WHERE repeat_key = ${key} AND group_id IS NOT NULL AND id <> ${existing?.id ?? ""}
      ORDER BY group_id, created_at
      LIMIT ${MAX_GROUPS_COMPARED}`;
    const match = others.find((o) =>
      sameAdvert(own, fingerprint({ descriptionText: o.description_text, city: o.city, locationText: o.location_text })),
    );
    if (match) return { repeatKey: key, groupId: match.group_id };
  }
  return { repeatKey: key, groupId: randomUUID() };
}

/**
 * WHERE clause that keeps one advert per group: the newest that passes
 * `filters`. Filtering first is what lets a Leeds search still find the Leeds
 * advert. `filters` must use bare column names of `jobs`.
 */
export function onePerGroup(filters: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`${filters} AND NOT EXISTS (
    SELECT 1 FROM jobs newer
    WHERE newer.group_id = jobs.group_id
      AND (newer.is_featured, newer.posted_date, newer.id) > (jobs.is_featured, jobs.posted_date, jobs.id)
      AND (${filters}))`;
}

/** Same, for lists already in memory and in display order. */
export function dropRepeats<T extends Pick<Job, "id" | "groupId">>(jobs: T[]): T[] {
  const seen = new Set<string>();
  return jobs.filter((j) => {
    const key = j.groupId ?? j.id;
    return !seen.has(key) && Boolean(seen.add(key));
  });
}

export type ListedJob = Job & { locationCount?: number };

/** Load jobs in the given order, with how many cities each is open in. */
export async function loadListed(ids: string[]): Promise<ListedJob[]> {
  if (ids.length === 0) return [];
  const jobs = await prisma.job.findMany({ where: { id: { in: ids } } });
  const groups = jobs.map((j) => j.groupId).filter((g): g is string => g != null);
  const counts = groups.length
    ? await prisma.$queryRaw<{ group_id: string; n: number }[]>`
        SELECT group_id, COUNT(DISTINCT city)::int AS n FROM jobs
        WHERE is_active AND group_id = ANY(${groups}) GROUP BY group_id`
    : [];
  const byGroup = new Map(counts.map((c) => [c.group_id, c.n]));
  const byId = new Map(jobs.map((j) => [j.id, j]));
  return ids.flatMap((id) => {
    const j = byId.get(id);
    return j ? [{ ...j, locationCount: byGroup.get(j.groupId ?? "") }] : [];
  });
}
