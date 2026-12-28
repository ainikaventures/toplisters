import { isCanadianProvince, resolveCountry, resolveUsState } from "./countries";

export interface ParsedLocation {
  city: string | null;
  region: string | null;
  countryCode: string | null;
  /** US state when the location names one. */
  usState: string | null;
  /** The country came from a bare two-letter code, which may be something else. */
  weakCountry: boolean;
  isRemote: boolean;
  raw: string;
}

const REMOTE_HINTS = /\b(remote|anywhere|work[\s-]?from[\s-]?home|wfh|distributed)\b/i;

// Usual short names → how GeoNames spells the city.
const CITY_ALIASES: Record<string, string> = {
  "new york": "New York City",
  nyc: "New York City",
  sf: "San Francisco",
  bangalore: "Bengaluru",
  zurich: "Zürich",
};

/** "Paris; Berlin" / "NYC • SF" / "Dublin OR Paris" → each place on its own. */
export function splitLocations(raw: string): string[] {
  return raw.split(/[;•]|\s+or\s+/i).map((s) => s.trim()).filter(Boolean);
}

/**
 * Split one free-form location into city, region and country. Purely lexical:
 * lib/geocoding/lookup.ts checks the pieces against real places.
 *
 * The right-most segment that names a country wins, because most postings put
 * the country last. "City, ST" keeps the state apart from the country, since
 * CA, IN, DE and others are both.
 */
export function parseLocation(raw: string | null | undefined): ParsedLocation {
  const input = (raw ?? "").trim();
  const isRemote = REMOTE_HINTS.test(input);
  const empty: ParsedLocation = {
    city: null, region: null, countryCode: null, usState: null, weakCountry: false, isRemote, raw: input,
  };
  if (!input || /^n\/?a$/i.test(input)) return empty;

  // "Bangalore - EC" is an office code, not Ecuador. "London - UK" is fine.
  const officeCode = /[^,\s]\s+-\s+([A-Z]{2})$/.exec(input);
  const cleaned =
    officeCode && !isRemote && !["US", "UK", "GB"].includes(officeCode[1])
      ? input.slice(0, input.lastIndexOf("-")).trim()
      : input;

  const segments = cleaned
    .replace(/\b(US|USA|UK)\s*[-:]\s*/g, "$1, ") // "US-Seattle"
    .replace(/\((.*?)\)/g, ", $1")
    .split(/[,·—–|/:]| - /)
    .map((s) => {
      const place = s.replace(REMOTE_HINTS, "").trim(); // "Remote India"
      return resolveCountry(place) ? place : s.trim();
    })
    .filter((s) => s && !(REMOTE_HINTS.test(s) && !resolveCountry(s)));

  let countryCode: string | null = null;
  let weakCountry = false;
  let countryIdx = -1;
  for (let i = segments.length - 1; i >= 0; i--) {
    // "San Francisco, CA" is California; "CA" alone is Canada.
    if (i >= 1 && resolveUsState(segments[i])) continue;
    countryCode = resolveCountry(segments[i]);
    if (countryCode) {
      countryIdx = i;
      weakCountry = /^[A-Z]{2}$/.test(segments[i]);
      break;
    }
  }

  // "US Remote", "Remote in the US"
  if (!countryCode && isRemote) countryCode = resolveCountry(/\b(US|USA|UK)\b/.exec(cleaned)?.[1]);

  const rest = segments.filter((s, i) => i !== countryIdx && !(countryCode && /^(US|USA|UK)$/.test(s)));
  const isPlace = (s: string) => !CITY_ALIASES[s.toLowerCase()] && s.toLowerCase() !== "washington";

  let usState: string | null = null;
  if (!countryCode || countryCode === "US") {
    // First segment is a city, unless it can only be a state ("Colorado").
    const at = rest.findIndex((s, i) => resolveUsState(s) && (i > 0 || (isPlace(s) && s.length > 2)));
    if (at >= 0) {
      usState = resolveUsState(rest[at]);
      rest.splice(at, 1);
    }
  }
  if (!countryCode && !usState) {
    const at = rest.findIndex((s, i) => i > 0 && isCanadianProvince(s));
    if (at >= 0) {
      countryCode = "CA";
      rest.splice(at, 1);
    }
  }

  const city = rest[0] ?? null;
  return {
    ...empty,
    city: city ? (CITY_ALIASES[city.toLowerCase()] ?? city) : null,
    region: rest[1] ?? null,
    countryCode,
    usState,
    weakCountry,
  };
}

/** Some boards (Cloudflare) put "Hybrid" in the location and the place in offices. */
export function pickLocation(name: string | undefined, offices: { name?: string }[] | undefined): string {
  const places = (offices ?? []).map((o) => o.name?.trim()).filter(Boolean).join("; ");
  const stated = name?.trim() ?? "";
  const onlyWorkMode = /^((hybrid|in-office|on-?site|distributed)[;,/\s]*)+$/i.test(stated);
  return (onlyWorkMode ? places || stated : stated || places) || "Unknown";
}
