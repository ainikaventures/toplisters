/** Sources that come straight from the employer. No database here. */
export const OWN_SOURCES = ["greenhouse", "lever", "ashby", "smartrecruiters", "workday", "company_site"];

export interface JobCount {
  source: string;
  country: string;
  count: number;
}

/** With fewer own jobs than one for every ten copies, we are probably reading
 *  only part of what the company advertises. */
const MIN_SHARE = 0.1;

export function coveredCountries(counts: JobCount[]) {
  const byCountry = new Map<string, { own: number; copies: number }>();
  for (const { source, country, count } of counts) {
    const c = byCountry.get(country) ?? { own: 0, copies: 0 };
    byCountry.set(country, c);
    c[OWN_SOURCES.includes(source) ? "own" : "copies"] += count;
  }
  const covered: string[] = [];
  const heldBack: { country: string; own: number; copies: number }[] = [];
  for (const [country, c] of [...byCountry].sort(([a], [b]) => a.localeCompare(b))) {
    // ZZ is "country unknown", so two such jobs may be in different places.
    if (c.own === 0 || country === "ZZ") continue;
    if (c.own >= c.copies * MIN_SHARE) covered.push(country);
    else heldBack.push({ country, ...c });
  }
  return { covered, heldBack };
}
