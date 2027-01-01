/** Rules for employers taken from the sponsor register. No database here. */
import type { SponsorRow } from "@/lib/sponsors/match";
import { slugify } from "@/lib/slug";
import { companyKey, isAgencyName } from "./names";

/** Licences for ordinary jobs; the rest are for sport, religion, charity work and so on. */
const JOB_ROUTES = new Set(["Skilled Worker", "Scale-up"]);
const TRADING_AS = /\s+(?:t\/a|trading as)\s+/i;

/** "Acme Ltd T/A Bright Homes": registered as the first, known as the second. */
export function namesOf(raw: string): { legal: string; trading: string } {
  const [legal, trading] = raw.trim().replace(/\s+/g, " ").split(TRADING_AS);
  return { legal, trading: trading || legal };
}

export function sponsorCandidates(rows: (SponsorRow & { town: string | null })[]) {
  const found = new Map<string, { key: string; name: string; legalName: string; town: string | null; routes: string[] }>();
  for (const row of rows) {
    const { legal, trading } = namesOf(row.name);
    const key = companyKey(trading);
    if (!key || isAgencyName(row.name) || isAgencyName(trading) || /(careers|jobs)$/.test(key)) continue;
    const c = found.get(key) ?? { key, name: trading, legalName: legal, town: row.town, routes: [] };
    found.set(key, c);
    if (row.route && !c.routes.includes(row.route)) c.routes.push(row.route);
  }
  return [...found.values()].filter((c) => c.routes.some((r) => JOB_ROUTES.has(r)));
}

/** Employers that are usually not on Companies House. */
export const isPublicBody = (name: string) => /\b(nhs|university|council|police|constabulary)\b/i.test(name) && !/\b(ltd|limited|llp|plc)\b/i.test(name);

const BUSY = new Set(["Social care", "Healthcare", "Hotels and accommodation", "Restaurants, pubs and catering", "Construction", "Technology"].map(slugify));
/** Accounts that only larger companies file. */
const LARGE = new Set(["FULL", "GROUP", "MEDIUM", "AUDIT EXEMPTION SUBSIDIARY"]);
const TINY = new Set(["MICRO ENTITY", "DORMANT", "NO ACCOUNTS FILED"]);

/** Higher is checked sooner; below zero is left alone, because we can't tell
 *  which company it is, or it is closed or a recruiter. */
export function priorityOf(name: string, registered: { status: string; accounts: string } | null, industry: string | null): number {
  if (!registered) return isPublicBody(name) ? 5 : -1;
  if (!registered.status.startsWith("Active") || industry === slugify("Recruitment and staffing")) return -1;
  return (LARGE.has(registered.accounts) ? 4 : TINY.has(registered.accounts) ? 0 : 1) + (industry && BUSY.has(industry) ? 2 : 0);
}

/** "Close Brothers Group plc" uses closebrothers.com. The site must still show
 *  the full name (see isCompanySite). */
export function shorterAddresses(name: string): string[] {
  const words = companyKey(name).split(" ");
  const short = [...words];
  while (short.length > 1 && EXTRA.has(short[short.length - 1])) short.pop();
  const joined = short.join("");
  return short.length < words.length && joined.length >= 4 ? [`${joined}.co.uk`, `${joined}.com`] : [];
}
const EXTRA = new Set(["group", "holdings", "holding", "services", "international", "europe", "company", "co", "solutions", "enterprises"]);

/** A site that gives company numbers must give this company's, and one on
 *  another country's address (.ie, .de) is for that country's business. */
export const isTheirSite = (c: { companyNumber: string | null }, website: string, numbers: string[]) =>
  !(/\.[a-z]{2}$/.test(new URL(website).hostname) && !/\.(uk|io|ai|co|me|tv|eu)$/.test(new URL(website).hostname)) &&
  (!c.companyNumber || numbers.length === 0 || numbers.includes(c.companyNumber));

/** The register often uses capitals only, so prefer the way the company writes
 *  its own name in its page titles. */
export function displayName(name: string, titles: string[]): string {
  const key = companyKey(name);
  const spaced = new RegExp(`(?<![a-z0-9])(?:the )?${key.split(" ").map((w) => (w === "and" ? "(?:and|&)" : [...w].join("['’]?"))).join("[^a-z0-9]+")}(?![a-z0-9])`, "i");
  const own = titles.flatMap((t) => t.match(spaced)?.[0] ?? []);
  const mixed = own.find((n) => /[a-z]/.test(n) && /[A-Z]/.test(n));
  if (mixed) return mixed;
  const plain = name.replace(/(\s+(ltd|limited|plc|llp)\b\.?)+\s*$/i, "").trim();
  if (/[a-z]/.test(plain)) return plain;
  // Words without vowels are initials: "BMW", "JCB".
  return plain.toLowerCase().replace(/[a-z][a-z'’]*/g, (w) =>
    /^(nhs|uk|it|hr)$/.test(w) || (w.length > 1 && !/[aeiouy]/.test(w)) ? w.toUpperCase() : /^(and|of|the|for|in|on|at)$/.test(w) ? w : w[0].toUpperCase() + w.slice(1),
  ).replace(/^./, (c) => c.toUpperCase());
}
