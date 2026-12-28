import { createHash } from "node:crypto";
import { normalizeCompany } from "@/lib/companies/normalize";
import type { Job } from "@/lib/generated/prisma/client";

/**
 * Which adverts are the same job repeated: same company, country, contract
 * type, seniority, pay and title (the key), and a near-identical description.
 * Anything doubtful stays separate.
 */

export type RepeatInput = Pick<
  Job,
  | "title" | "companyName" | "countryCode" | "city" | "locationText" | "jobType" | "experienceLevel"
  | "salaryMin" | "salaryMax" | "salaryCurrency" | "salaryPeriod" | "descriptionText"
>;

const MIN_WORDS = 20;
const NEAR_IDENTICAL = 0.95;
const SHINGLE = 3;

// Names one employer uses for the same job. The descriptions must still match.
const SAME_JOB_WORDS = /\b(technician|patrol)\b/g; // → mechanic

const plain = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const words = (s: string) => s.replace(/[^\p{L}\p{N}+#]+/gu, " ").trim();

/** Remove the job's own place names, so "Carer - Leeds" equals "Carer - York". */
function withoutPlace(text: string, job: Pick<RepeatInput, "city" | "locationText">): string {
  const places = [job.city ?? "", ...job.locationText.split(/[,;/|()]/)]
    .map((p) => words(plain(p)))
    .filter((p) => p.length > 2);
  let out = ` ${words(plain(text))} `;
  for (const p of new Set(places)) out = out.replaceAll(` ${p} `, " ");
  return out.trim();
}

export function normalizeTitle(job: Pick<RepeatInput, "title" | "city" | "locationText">): string {
  const title = job.title.replace(/\(\s*[mwfdxh](\s*[/|,]\s*[mwfdxh])+\s*\)/gi, " ");
  return (withoutPlace(title, job) || words(plain(title))).replace(SAME_JOB_WORDS, "mechanic");
}

export function repeatKey(job: RepeatInput): string {
  const parts = [
    normalizeCompany(job.companyName) || plain(job.companyName).trim(),
    job.countryCode, job.jobType, job.experienceLevel,
    job.salaryMin, job.salaryMax, job.salaryCurrency, job.salaryPeriod,
    normalizeTitle(job),
  ];
  return createHash("sha1").update(JSON.stringify(parts)).digest("hex");
}

/** Pay, hours and contract wording: one difference here means another job. */
function terms(text: string): string {
  const t = plain(text);
  const pay = t.match(/[£$€]\s?\d[\d,.]*\d?k?|\b\d{2,3},\d{3}\b|\b\d{2,3}k\b/g) ?? [];
  const hours = t.match(/\b\d+(\.\d+)?\s*(hours|hrs|days)\b/g) ?? [];
  const contract = t.match(/\b(fixed[- ]term|part[- ]time|full[- ]time|permanent|temporary|maternity cover|night shifts?)\b/g) ?? [];
  const norm = [...pay, ...hours, ...contract].map((v) => v.replace(/[\s,-]|\.$/g, ""));
  return [...new Set(norm)].sort().join("|");
}

export interface Fingerprint {
  terms: string;
  shingles: Set<string>;
}

/** Null when the text is too short to judge. */
export function fingerprint(job: Pick<RepeatInput, "descriptionText" | "city" | "locationText">): Fingerprint | null {
  const w = withoutPlace(job.descriptionText, job).split(" ");
  if (w.length < MIN_WORDS) return null;
  const shingles = new Set<string>();
  for (let i = 0; i + SHINGLE <= w.length; i++) shingles.add(w.slice(i, i + SHINGLE).join(" "));
  return { terms: terms(job.descriptionText), shingles };
}

export function similarity(a: Fingerprint, b: Fingerprint): number {
  let shared = 0;
  for (const s of a.shingles) if (b.shingles.has(s)) shared++;
  return shared / (a.shingles.size + b.shingles.size - shared);
}

/** For two jobs with the same repeatKey(). */
export function sameAdvert(a: Fingerprint | null, b: Fingerprint | null): boolean {
  return a != null && b != null && a.terms === b.terms && similarity(a, b) >= NEAR_IDENTICAL;
}

/** Keep the first of each group, for lists already in display order. */
export function dropRepeats<T extends Pick<Job, "id" | "groupId">>(jobs: T[]): T[] {
  const seen = new Set<string>();
  return jobs.filter((j) => {
    const key = j.groupId ?? j.id;
    return !seen.has(key) && Boolean(seen.add(key));
  });
}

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
