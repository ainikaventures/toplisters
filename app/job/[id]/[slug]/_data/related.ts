import "server-only";
import { prisma } from "@/lib/db";
import { Prisma, type Job } from "@/lib/generated/prisma/client";
import { hasCategory } from "@/lib/format";
import { titleWords, titleScore } from "@/lib/classify/similar";
import { capPerCompany, dropRepeats } from "@/lib/classify/repeats";
import { loadListed, type ListedJob } from "@/lib/jobs/repeats";

const CANDIDATES = 300;
const MAX_PER_COMPANY = 2;

/**
 * "Similar roles": jobs in the same country whose titles share words with this
 * one, best match first, then newer jobs in the same category. Shows fewer
 * cards rather than unrelated ones.
 */
export async function fetchSimilarJobs(job: Job, take = 8): Promise<ListedJob[]> {
  const words = titleWords(job.title);
  const known = hasCategory(job.category);
  const base = Prisma.sql`is_active = true AND country_code = ${job.countryCode} AND id <> ${job.id}
    AND (group_id IS NULL OR group_id <> ${job.groupId ?? ""})`;
  const candidates = (extra: Prisma.Sql) => prisma.$queryRaw<
    { id: string; title: string; companyName: string; groupId: string | null; category: string }[]
  >`
    SELECT id, title, company_name AS "companyName", group_id AS "groupId", category
    FROM jobs WHERE ${base} AND ${extra}
    ORDER BY posted_date DESC LIMIT ${CANDIDATES}`;

  // websearch_to_tsquery never errors on odd input; "or" matches any word.
  const query = words.join(" or ");
  const inTitle = Prisma.sql`search_vector @@ websearch_to_tsquery('english', ${query})
    AND to_tsvector('english', title) @@ websearch_to_tsquery('english', ${query})`;
  const [byTitle, byCategory] = await Promise.all([
    words.length ? candidates(known ? Prisma.sql`${inTitle} AND category = ${job.category}` : inTitle) : [],
    known ? candidates(Prisma.sql`category = ${job.category}`) : [],
  ]);

  const ranked = [...new Map([...byTitle, ...byCategory].map((c) => [c.id, c])).values()]
    .map((c) => ({ ...c, score: titleScore(words, titleWords(c.title)) }))
    // Without a shared category, one common word ("manager") isn't enough.
    .filter((c) => known || c.score >= 0.5)
    .sort((a, b) => b.score - a.score); // stable: newest first within a score
  const picked = capPerCompany(dropRepeats(ranked), MAX_PER_COMPANY, take);
  return loadListed(picked.map((c) => c.id));
}
