/**
 * When a job leaves Toplisters. Pure rules; lib/jobs/archive.ts applies them.
 * A job is archived 60 days after it first went live here, or when it closes at
 * its source, whichever comes first.
 */
const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;

export const MAX_AGE_DAYS = 60;
/** Successful fetches of a company's full board in a row without the job. */
const MISSES_TO_CLOSE = 3;
/** Feeds that only return a part of their jobs: unseen for this long. */
const UNSEEN_DAYS = 30;
/** A source silent for longer than this has had an outage. */
const OUTAGE_DAYS = 3;
/** A run may archive this share of a source's live jobs, or MIN_LARGE jobs. */
const MAX_SHARE = 0.2;
const MIN_LARGE = 20;

export type ArchiveReason = "age" | "closed" | "closing_date" | "not_seen" | "earlier";

interface Dates {
  firstSeenAt: Date | null;
  createdAt: Date;
}

export const firstSeen = (job: Dates) => job.firstSeenAt ?? job.createdAt;

const tooOld = (job: Dates, now: Date) => now.getTime() - firstSeen(job).getTime() > MAX_AGE_DAYS * DAY;

/** Sources give a closing day, often as midnight, so allow the whole day. */
const pastClosing = (closingDate: Date | null, now: Date) =>
  closingDate != null && now.getTime() - closingDate.getTime() > DAY;

export interface LiveJob extends Dates {
  source: string;
  board: string | null;
  missedFetches: number;
  lastSeenAt: Date;
  closingDate: Date | null;
  isUserSubmitted: boolean;
}

/** Why a live job should be archived now, or null. `steady` = sources that have
 *  answered throughout the unseen period. */
export function archiveReason(job: LiveJob, now: Date, steady: Set<string>): ArchiveReason | null {
  const unseen = now.getTime() - job.lastSeenAt.getTime();
  if (tooOld(job, now)) return "age";
  if (pastClosing(job.closingDate, now)) return "closing_date";
  if (job.board != null) return job.missedFetches >= MISSES_TO_CLOSE && unseen > DAY ? "closed" : null;
  if (!job.isUserSubmitted && steady.has(job.source) && unseen > UNSEEN_DAYS * DAY) return "not_seen";
  return null;
}

export interface Health {
  okSince: Date;
  lastOkAt: Date;
}

/** Streak after a fetch that returned jobs; a long gap starts a new one. */
export function nextHealth(prev: Health | null, now: Date): Health {
  const gap = prev ? now.getTime() - prev.lastOkAt.getTime() : Infinity;
  return { okSince: prev && gap <= OUTAGE_DAYS * DAY ? prev.okSince : now, lastOkAt: now };
}

export const answering = (lastOkAt: Date, now: Date) => now.getTime() - lastOkAt.getTime() <= OUTAGE_DAYS * DAY;

export const isSteady = (h: Health, now: Date) =>
  answering(h.lastOkAt, now) && now.getTime() - h.okSince.getTime() > UNSEEN_DAYS * DAY;

/** Too many at once usually means a fault, not jobs closing. */
export const unusuallyLarge = (archiving: number, live: number) =>
  archiving > MIN_LARGE && archiving > live * MAX_SHARE;

/**
 * Whether a re-imported job is live. Never revives a job that is unapproved,
 * past 60 days or past its closing date; one that only went missing comes back.
 */
export function importState(
  job: Dates & { isActive: boolean; moderationStatus: string; archiveReason: string | null; closingDate: Date | null },
  now: Date,
) {
  if (job.isActive) return {};
  if (job.moderationStatus !== "approved" || job.archiveReason === "age") return {};
  if (tooOld(job, now) || pastClosing(job.closingDate, now)) return {};
  return { isActive: true, archivedAt: null, archiveReason: null };
}

/** "On Toplisters for 12 days" */
export function timeOnSite(job: Dates, now = new Date()): string {
  const days = Math.floor((now.getTime() - firstSeen(job).getTime()) / DAY);
  if (days < 1) return "Added to Toplisters today";
  return `On Toplisters for ${days} ${days === 1 ? "day" : "days"}`;
}

/**
 * Sources whose terms don't let us keep closed jobs. Adzuna: "closed jobs
 * removed" (developer.adzuna.com/docs/terms_of_service, read 2026-12-28). See
 * info/COMPLIANCE.md. Their archived pages are not shown at all.
 */
export const NO_ARCHIVE_SOURCES = ["adzuna"];

/** Whether a job has a public page: live jobs, and archived ones we may keep. */
export const hasPage = (job: { isActive: boolean; moderationStatus: string; source: string }) =>
  job.isActive || (job.moderationStatus === "approved" && !NO_ARCHIVE_SOURCES.includes(job.source));

/** Time to undo a wrong archive before the advert's content is erased. */
export const ERASE_AFTER_DAYS = 7;
