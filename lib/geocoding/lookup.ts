import { prisma } from "@/lib/db";
import type { Prisma } from "@/lib/generated/prisma/client";
import { isMainMarket, resolveCountry } from "./countries";
import { parseLocation, splitLocations } from "./parse";

export interface GeocodeResult {
  countryCode: string | null;
  region: string | null;
  city: string | null;
  lat: number;
  lng: number;
}

const JITTER_RADIUS_DEGREES = 0.05; // ~5 km, per spec line 68

function jitter(value: number): number {
  return value + (Math.random() * 2 - 1) * JITTER_RADIUS_DEGREES;
}

function normalize(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

// Bump when the rules change, so old answers in geocode_cache are not reused.
const CACHE_VERSION = "v2:";

// A name with no country must be a sizeable place, or "Arizona" lands in Honduras.
const MIN_POPULATION_WITHOUT_COUNTRY = 15_000;
const BIG_CITY = 100_000;

type Place = GeocodeResult;

async function findCity(name: string, where: Prisma.CityWhereInput): Promise<Place | null> {
  const candidates = await prisma.city.findMany({
    where: { ...where, OR: [{ name }, { asciiName: name }] },
    orderBy: { population: "desc" },
    take: 5,
  });
  const match = candidates.find((c) => normalize(c.name) === normalize(name)) ?? candidates[0];
  return match
    ? { countryCode: match.countryCode, region: match.admin1Code, city: match.name, lat: match.lat, lng: match.lng }
    : null;
}

/** Country known, town not: pin the largest city, but claim no city. */
async function countryOnly(countryCode: string, admin1Code?: string): Promise<Place | null> {
  const major = await prisma.city.findFirst({
    where: { countryCode, ...(admin1Code ? { admin1Code } : {}) },
    orderBy: { population: "desc" },
  });
  return major ? { countryCode, region: admin1Code ?? null, city: null, lat: major.lat, lng: major.lng } : null;
}

async function resolvePlace(raw: string): Promise<Place | null> {
  const { city, region, countryCode, usState, weakCountry } = parseLocation(raw);
  const anywhere = () => findCity(city!, { population: { gte: MIN_POPULATION_WITHOUT_COUNTRY } });

  if (usState) {
    const inState = city ? await findCity(city, { countryCode: "US", admin1Code: usState }) : null;
    if (inState) return inState;
    if (city && !countryCode) {
      // "Berlin, DE", "Bangalore, IN", "Tbilisi, Georgia": the state was a country.
      const country = usState === "GA" ? "GE" : resolveCountry(usState);
      const abroad = country ? await findCity(city, { countryCode: country }) : null;
      if (abroad) return abroad;
    }
    // "San Francisco, Seattle, New York" is a list of cities, not a state.
    const big = city ? await findCity(city, { population: { gte: BIG_CITY }, ...(countryCode ? { countryCode } : {}) }) : null;
    if (big) return big;
    // Bare "Georgia" could be either.
    if (usState === "GA" && !city && !countryCode) return null;
    return countryOnly("US", usState);
  }

  if (countryCode) {
    const found = city ? await findCity(city, { countryCode }) : null;
    if (found) return { ...found, region: region ?? found.region };
    // A town we don't know stays in the stated country: a UK village must not
    // become its American namesake. A bare code outside our main markets is
    // weaker evidence than a well-known city.
    if (city && weakCountry && !isMainMarket(countryCode)) {
      const known = await anywhere();
      if (known) return known;
    }
    return countryOnly(countryCode);
  }

  return city ? anywhere() : null;
}

/**
 * Resolve a free-form job location to coordinates, using the first place in it
 * that we recognise. Null when we can't tell. Results are cached by the raw
 * text; coordinates are jittered ~5 km so jobs in one city don't stack.
 */
export async function geocode(rawLocation: string): Promise<GeocodeResult | null> {
  const raw = rawLocation.trim();
  if (!raw) return null;
  const key = CACHE_VERSION + raw;

  const cached = await prisma.geocodeCache.findUnique({ where: { rawLocation: key } });
  if (cached && cached.lat !== null && cached.lng !== null) {
    await prisma.geocodeCache.update({
      where: { id: cached.id },
      data: { hits: { increment: 1 } },
    });
    return {
      countryCode: cached.countryCode,
      region: cached.region,
      city: cached.city,
      lat: jitter(cached.lat),
      lng: jitter(cached.lng),
    };
  }

  let resolved: Place | null = null;
  for (const part of splitLocations(raw)) {
    resolved = await resolvePlace(part);
    if (resolved) break;
  }

  // Misses are stored too, and overwritten if the place resolves later.
  const row = {
    countryCode: resolved?.countryCode ?? null,
    region: resolved?.region ?? null,
    city: resolved?.city ?? null,
    lat: resolved?.lat ?? null,
    lng: resolved?.lng ?? null,
  };
  await prisma.geocodeCache.upsert({
    where: { rawLocation: key },
    create: { rawLocation: key, ...row },
    update: { ...row, hits: { increment: 1 } },
  });

  return resolved ? { ...resolved, lat: jitter(resolved.lat), lng: jitter(resolved.lng) } : null;
}
