// Country name and common-alias → ISO 3166-1 alpha-2 lookup.
// Used by the location parser when a job posting writes a country in prose
// ("United Kingdom", "UK", "England") instead of a code. Case-insensitive.
//
// This list is for aliases in our main markets; every other country is matched
// by its English name.

const COUNTRY_ALIASES: Record<string, string> = {
  // United Kingdom
  "united kingdom": "GB",
  "great britain": "GB",
  uk: "GB",
  "u.k.": "GB",
  britain: "GB",
  england: "GB",
  scotland: "GB",
  wales: "GB",
  "northern ireland": "GB",

  // United States
  us: "US",
  "united states": "US",
  "united states of america": "US",
  usa: "US",
  "u.s.": "US",
  "u.s.a.": "US",
  america: "US",
  "san francisco bay area": "US",

  // Common European
  germany: "DE",
  deutschland: "DE",
  france: "FR",
  spain: "ES",
  españa: "ES",
  italy: "IT",
  italia: "IT",
  netherlands: "NL",
  holland: "NL",
  belgium: "BE",
  ireland: "IE",
  poland: "PL",
  portugal: "PT",
  sweden: "SE",
  norway: "NO",
  denmark: "DK",
  finland: "FI",
  switzerland: "CH",
  austria: "AT",
  greece: "GR",
  "czech republic": "CZ",
  czechia: "CZ",

  // Anglophone
  canada: "CA",
  australia: "AU",
  "new zealand": "NZ",
  india: "IN",
  singapore: "SG",

  // Other
  brazil: "BR",
  brasil: "BR",
  mexico: "MX",
  méxico: "MX",
  japan: "JP",
  china: "CN",
  "south korea": "KR",
  korea: "KR",
  uae: "AE",
  "united arab emirates": "AE",
  "south africa": "ZA",
};

const REGION_NAMES = new Intl.DisplayNames(["en"], { type: "region" });

/** Assigned ISO-2 codes and their English names, from the runtime's own data. */
const CODE_BY_NAME = new Map<string, string>();
const ISO_CODES = new Set<string>();
for (let a = 65; a <= 90; a++) {
  for (let b = 65; b <= 90; b++) {
    const code = String.fromCharCode(a, b);
    // Retired or non-country codes the runtime still names.
    if (["AN", "BU", "CS", "DD", "EU", "EZ", "FX", "NT", "QO", "SU", "TP", "UK", "UN", "XA", "XB", "YD", "YU", "ZR", "ZZ"].includes(code)) continue;
    const name = REGION_NAMES.of(code);
    if (!name || name === code) continue;
    ISO_CODES.add(code);
    CODE_BY_NAME.set(name.toLowerCase(), code);
  }
}
for (const [name, code] of Object.entries({ turkey: "TR", "hong kong": "HK", macau: "MO", "ivory coast": "CI", palestine: "PS", burma: "MM" }))
  CODE_BY_NAME.set(name, code);
// Also a US state; the lookup decides from the city.
CODE_BY_NAME.delete("georgia");

// Codes for our main markets, trusted even when the town isn't in our data.
const MAIN_MARKETS = new Set(Object.values(COUNTRY_ALIASES));

export function isMainMarket(code: string): boolean {
  return MAIN_MARKETS.has(code);
}

/** Normalise free-form country text to ISO-2. Returns null if unresolved. */
export function resolveCountry(input: string | null | undefined): string | null {
  const trimmed = (input ?? "").trim().replace(/^the\s+/i, "");
  const key = trimmed.toLowerCase();
  if (COUNTRY_ALIASES[key]) return COUNTRY_ALIASES[key];
  if (CODE_BY_NAME.has(key)) return CODE_BY_NAME.get(key)!;
  // Codes count only in capitals. "NA" is "not applicable" or North America,
  // so Namibia needs its name.
  if (/^[A-Z]{2}$/.test(trimmed) && trimmed !== "NA" && ISO_CODES.has(trimmed)) return trimmed;
  return null;
}

const US_STATES: Record<string, string> = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO", connecticut: "CT",
  delaware: "DE", florida: "FL", georgia: "GA", hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA",
  kansas: "KS", kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD", massachusetts: "MA", michigan: "MI",
  minnesota: "MN", mississippi: "MS", missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV", "new hampshire": "NH",
  "new jersey": "NJ", "new mexico": "NM", "new york": "NY", "north carolina": "NC", "north dakota": "ND", ohio: "OH",
  oklahoma: "OK", oregon: "OR", pennsylvania: "PA", "rhode island": "RI", "south carolina": "SC", "south dakota": "SD",
  tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT", virginia: "VA", washington: "WA", "west virginia": "WV",
  wisconsin: "WI", wyoming: "WY", "district of columbia": "DC",
};
const US_STATE_CODES = new Set(Object.values(US_STATES));
// Only those that are not also country codes.
const CA_PROVINCES = new Set(["ON", "BC", "AB", "QC", "MB", "NS", "NB", "ontario", "british columbia", "alberta", "quebec", "québec", "manitoba", "nova scotia"]);

/** "CA" / "California" → "CA". Codes must be in capitals. */
export function resolveUsState(input: string): string | null {
  const t = input.trim();
  return US_STATE_CODES.has(t) ? t : US_STATES[t.toLowerCase()] ?? null;
}

export function isCanadianProvince(input: string): boolean {
  const t = input.trim();
  return CA_PROVINCES.has(t) || CA_PROVINCES.has(t.toLowerCase());
}

/** Best-effort canonical display name for an ISO-2 code (used in UI fallbacks). */
export function isoToDisplayName(iso2: string): string {
  // Reverse lookup of the canonical alias (first match wins).
  for (const [name, code] of Object.entries(COUNTRY_ALIASES)) {
    if (code === iso2) {
      return name.replace(/\b\w/g, (c) => c.toUpperCase());
    }
  }
  return iso2;
}

/** Three-letter codes, for fields that hold only a country. Too easily confused
 *  with words and airports to look for in free text. */
export const ISO3: Record<string, string> = {
  GBR: "GB", USA: "US", IRL: "IE", FRA: "FR", DEU: "DE", ESP: "ES", ITA: "IT", PRT: "PT", NLD: "NL", BEL: "BE", LUX: "LU", CHE: "CH",
  AUT: "AT", DNK: "DK", SWE: "SE", NOR: "NO", FIN: "FI", ISL: "IS", POL: "PL", CZE: "CZ", SVK: "SK", HUN: "HU", ROU: "RO", BGR: "BG",
  GRC: "GR", HRV: "HR", SVN: "SI", SRB: "RS", EST: "EE", LVA: "LV", LTU: "LT", UKR: "UA", TUR: "TR", CYP: "CY", MLT: "MT", CAN: "CA",
  MEX: "MX", BRA: "BR", ARG: "AR", CHL: "CL", COL: "CO", PER: "PE", AUS: "AU", NZL: "NZ", IND: "IN", PAK: "PK", BGD: "BD", LKA: "LK",
  CHN: "CN", HKG: "HK", TWN: "TW", JPN: "JP", KOR: "KR", SGP: "SG", MYS: "MY", THA: "TH", VNM: "VN", IDN: "ID", PHL: "PH", ARE: "AE",
  SAU: "SA", QAT: "QA", ISR: "IL", EGY: "EG", MAR: "MA", NGA: "NG", KEN: "KE", GHA: "GH", ZAF: "ZA",
};
