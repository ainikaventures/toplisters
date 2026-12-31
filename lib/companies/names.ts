/**
 * Who a company is, from its name. Only legal endings are dropped, so "Phoenix
 * Group" and "Phoenix Software" stay two companies while "Phoenix Group" and
 * "Phoenix Group plc" are one.
 */
export function companyKey(raw: string): string {
  const name = raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f'’]/g, "")
    // "Acme Ltd T/A Bright Homes" trades as Bright Homes.
    .replace(/^.*\b(?:t\/a|trading as)\b\s*/, "")
    .replace(/&/g, " and ")
    .replace(/\([^)]*\)/g, " ")
    .replace(/\.(com|co\.uk|org\.uk|org|uk)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  const words = name.split(" ").filter(Boolean);
  if (words.length > 1 && words[0] === "the") words.shift();
  while (words.length > 1 && LEGAL.has(words[words.length - 1])) words.pop();
  return words.join(" ");
}

const LEGAL = new Set(["ltd", "limited", "plc", "llp", "llc", "lp", "inc", "incorporated", "corp", "corporation", "cic", "cio", "gmbh", "pvt", "uk", "gb"]);

const AGENCY_WORDS =
  /\b(recruit\w*|staffing|personnel|resourcing|headhunt\w*|employment (agency|services|bureau)|(executive|search) (search|selection)|search and selection|talent (solutions|partners?|acquisition)|temps?|umbrella|jobs?board)\b/;
const AGENCIES = new Set([
  "academics", "adecco", "blue arrow", "brook street", "gi group", "hays", "hays specialist", "hiring people", "impellam",
  "kelly services", "manpower", "michael page", "page personnel", "office angels", "pertemps", "randstad", "reed",
  "robert half", "robert walters", "tradewind", "teaching personnel", "kingdom people", "morson talent", "uber eats",
]);

/** Recruiters and gig apps: they advertise for others, so they get no employer profile. */
export function isAgencyName(name: string): boolean {
  const key = companyKey(name);
  return AGENCIES.has(key) || /^(michael page|hays|reed|randstad|adecco|manpower) /.test(key + " ") || AGENCY_WORDS.test(key);
}
