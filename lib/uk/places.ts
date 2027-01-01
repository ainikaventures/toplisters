import { prisma } from "@/lib/db";
import { countyByCode, type County } from "./counties";

export interface UkPlace {
  town: string;
  county: County;
  lat: number;
  lng: number;
  population: number;
}

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, " ").trim();
/** Rough km between two points; fine at UK latitudes. */
const km = (aLat: number, aLng: number, bLat: number, bLng: number) => Math.hypot((aLat - bLat) * 111, (aLng - bLng) * 65);

/** A point further than this from any known town is not placed. */
const MAX_KM = 25;

/** Finds the town and county for a name or a point. */
export class UkPlaces {
  private byName = new Map<string, UkPlace[]>();
  private grid = new Map<string, UkPlace[]>();

  constructor(readonly all: UkPlace[]) {
    for (const p of all) {
      const name = fold(p.town);
      this.byName.set(name, [...(this.byName.get(name) ?? []), p]);
      const cell = `${Math.floor(p.lat * 2)}:${Math.floor(p.lng * 2)}`;
      this.grid.set(cell, [...(this.grid.get(cell) ?? []), p]);
    }
  }

  /**
   * By name. When several towns share a name, only a point can tell them apart,
   * unless one is far bigger than the rest (Newport in Wales, not Shropshire).
   */
  named(name: string, near?: { lat: number; lng: number }): UkPlace | null {
    const found = this.byName.get(fold(name)) ?? [];
    if (found.length === 0) return null;
    if (near) {
      const best = [...found].sort((a, b) => km(a.lat, a.lng, near.lat, near.lng) - km(b.lat, b.lng, near.lat, near.lng))[0];
      return km(best.lat, best.lng, near.lat, near.lng) <= MAX_KM ? best : null;
    }
    const [first, second] = [...found].sort((a, b) => b.population - a.population);
    return !second || second.county === first.county || first.population > second.population * 5 ? first : null;
  }

  nearest(lat: number, lng: number): UkPlace | null {
    let best: UkPlace | null = null;
    let distance = MAX_KM;
    const y = Math.floor(lat * 2);
    const x = Math.floor(lng * 2);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++)
        for (const p of this.grid.get(`${y + dy}:${x + dx}`) ?? []) {
          const d = km(p.lat, p.lng, lat, lng);
          if (d < distance) [best, distance] = [p, d];
        }
    return best;
  }

  /** The largest town in each county, for searching it. */
  mainTowns(): UkPlace[] {
    const main = new Map<string, UkPlace>();
    for (const p of this.all) if (p.population > (main.get(p.county.slug)?.population ?? -1)) main.set(p.county.slug, p);
    return [...main.values()];
  }
}

export async function loadUkPlaces(): Promise<UkPlaces> {
  const rows = await prisma.city.findMany({
    where: { countryCode: "GB" },
    select: { name: true, admin1Code: true, admin2Code: true, lat: true, lng: true, population: true },
  });
  return new UkPlaces(
    rows.flatMap((r) => {
      const county = countyByCode(r.admin1Code, r.admin2Code);
      return county ? [{ town: r.name, county, lat: r.lat, lng: r.lng, population: r.population }] : [];
    }),
  );
}

const POSTCODE = /^[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2}$/;

/** Points for full postcodes, from postcodes.io (free, no key, 100 a call). */
export async function postcodePoints(raw: string[]): Promise<Map<string, { lat: number; lng: number }>> {
  const points = new Map<string, { lat: number; lng: number }>();
  const codes = [...new Set(raw.map((r) => r.replace(/\s+/g, "").toUpperCase()).filter((r) => POSTCODE.test(r)))];
  for (let i = 0; i < codes.length; i += 100) {
    const res = await fetch("https://api.postcodes.io/postcodes?filter=longitude,latitude", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ postcodes: codes.slice(i, i + 100) }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`postcodes.io returned ${res.status}`);
    const data = (await res.json()) as { result: { query: string; result: { latitude: number | null; longitude: number | null } | null }[] };
    for (const { query, result } of data.result)
      if (result?.latitude != null && result.longitude != null) points.set(query, { lat: result.latitude, lng: result.longitude });
  }
  return points;
}
