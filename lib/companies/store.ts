import { prisma } from "@/lib/db";
import { slugify } from "@/lib/slug";
import type { County } from "@/lib/uk/counties";

export interface FoundLocation {
  county: County;
  town: string;
}

/** Known companies by key, and slugs that stay the same from run to run. */
export async function companySlugs() {
  const rows = await prisma.company.findMany({
    select: { id: true, slug: true, normalizedName: true, ukEmployer: true, foundVia: true, companyNames: true },
  });
  const byKey = new Map(rows.map((r) => [r.normalizedName, r]));
  const taken = new Set(rows.map((r) => r.slug));
  return {
    byKey,
    slugFor(key: string): string | null {
      const existing = byKey.get(key);
      if (existing) return existing.slug;
      const base = slugify(key);
      if (!base) return null;
      let slug = base;
      for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
      taken.add(slug);
      return slug;
    },
  };
}

export async function saveLocations(rows: { companyId: string; place: FoundLocation }[]): Promise<number> {
  let added = 0;
  for (let i = 0; i < rows.length; i += 5000)
    added += (
      await prisma.companyLocation.createMany({
        data: rows.slice(i, i + 5000).map(({ companyId, place }) => ({
          companyId, county: place.county.slug, nation: place.county.nation, town: place.town,
        })),
        skipDuplicates: true,
      })
    ).count;
  return added;
}
