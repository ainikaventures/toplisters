/** Rules for matching an employer to a Companies House record. No database here. */
import { parseCsv } from "@/lib/sponsors/register";
import { companyKey } from "./names";

export interface Registered {
  number: string;
  name: string;
  status: string;
  town: string;
  sic: string[];
  /** Kind of accounts filed, which shows roughly how large it is. */
  accounts: string;
}

/** One line of the file. Columns are fixed: see the header row. */
export function parseRegistered(line: string): Registered | null {
  const c = parseCsv(line)[0];
  if (!c || c.length < 30 || c[1] === " CompanyNumber" || !/^[A-Z0-9]{8}$/.test(c[1])) return null;
  return {
    number: c[1],
    name: c[0].trim(),
    status: c[11],
    town: c[6].trim(),
    sic: c.slice(26, 30).map((s) => s.match(/^\d{5}/)?.[0] ?? "").filter(Boolean),
    accounts: c[19],
  };
}

/** Registration numbers a website gives for its company. */
export function numbersOnSite(text: string): string[] {
  const found = new Set<string>();
  const re = /(?:compan(?:y|ies house)|registration|registered|reg\.?)[^0-9]{0,45}?\b((?:SC|NI|OC|SO|NC)\s?\d{6}|\d{7,8})\b/gi;
  for (const m of text.matchAll(re)) {
    const n = m[1].replace(/\s/g, "").toUpperCase();
    found.add(/^\d+$/.test(n) ? n.padStart(8, "0") : n);
  }
  return [...found].slice(0, 5);
}

const isLegalName = (name: string) => /\b(ltd|limited|plc|llp|cic)\b\.?\s*$/i.test(name);

interface Employer {
  name: string;
  companyNames: string[];
  siteNumbers: string[];
}

/** Which names are safe to look up. "Drive Ltd" is a legal name; "DRIVE" on its
 *  own could be any of many companies, so it needs a number from its website. */
export function searchableKeys(e: Employer): string[] {
  const names = [e.name, ...e.companyNames];
  return [...new Set(names.filter((n) => companyKey(n).includes(" ") || isLegalName(n)).map(companyKey))];
}

/**
 * Pick the registered company that is this employer, or null if unsure. A name
 * alone is enough only when the employer uses its full legal name; otherwise the
 * registered town must be in an area where it hires (`hiresNear`).
 */
export function pickRegistered(
  e: Employer,
  byNumber: Registered[],
  byName: Registered[],
  hiresNear: (town: string) => boolean,
): Registered | null {
  const words = new Set(companyKey(e.name).split(" ").filter((w) => w.length > 2));
  // A site can also show the number of a parent or its web designer.
  const own = byNumber.filter((r) => companyKey(r.name).split(" ").some((w) => words.has(w)));
  if (own.length > 0) return own.find((r) => companyKey(r.name) === companyKey(e.name)) ?? (own.length === 1 ? own[0] : null);
  const active = byName.filter((r) => r.status.startsWith("Active"));
  const pool = active.length > 0 ? active : byName;
  if (pool.length !== 1) return null;
  return [e.name, ...e.companyNames].some(isLegalName) || hiresNear(pool[0].town) ? pool[0] : null;
}
