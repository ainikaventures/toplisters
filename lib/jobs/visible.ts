import { Prisma } from "@/lib/generated/prisma/client";

/** Adzuna's terms say closed jobs must be removed. */
const NO_CLOSED_JOBS = ["adzuna"];

/** Jobs that have a public page: live ones, and closed ones we may keep.
 *  Leaves out posts still waiting for review, or refused. */
export const PUBLIC_JOB: Prisma.JobWhereInput = {
  isReplaced: false,
  OR: [{ isActive: true }, { moderationStatus: "approved", source: { notIn: NO_CLOSED_JOBS } }],
};

/** PUBLIC_JOB for raw SQL. */
export const publicJobSql = () =>
  Prisma.sql`NOT is_replaced AND (is_active OR (moderation_status::text = 'approved' AND source <> ALL(${NO_CLOSED_JOBS})))`;

export const hasPublicPage = (job: { isActive: boolean; isReplaced: boolean; moderationStatus: string; source: string }) =>
  job.isActive || (!job.isReplaced && job.moderationStatus === "approved" && !NO_CLOSED_JOBS.includes(job.source));
