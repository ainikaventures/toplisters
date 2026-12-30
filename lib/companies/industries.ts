import { slugify } from "@/lib/slug";

/** Plain industry names, by the first two digits of a UK SIC 2007 code. */
const DATA: [string, string][] = [
  ["Farming, forestry and fishing", "01 02 03"],
  ["Mining and quarrying", "05 06 07 08 09"],
  ["Food and drink production", "10 11 12"],
  ["Manufacturing", "13 14 15 16 17 18 19 20 22 23 24 25 27 28 31 32 33"],
  ["Pharmaceuticals", "21"],
  ["Electronics", "26"],
  ["Vehicles and aerospace", "29 30"],
  ["Energy, water and waste", "35 36 37 38 39"],
  ["Construction", "41 42 43"],
  ["Motor trade", "45"],
  ["Wholesale", "46"],
  ["Retail", "47"],
  ["Transport and logistics", "49 50 51 52 53"],
  ["Hotels and accommodation", "55"],
  ["Restaurants, pubs and catering", "56"],
  ["Media and publishing", "58 59 60"],
  ["Telecoms", "61"],
  ["Technology", "62 63"],
  ["Finance and insurance", "64 65 66"],
  ["Property", "68"],
  ["Legal and accounting", "69"],
  ["Management consultancy", "70"],
  ["Architecture and engineering", "71"],
  ["Science and research", "72"],
  ["Advertising and market research", "73"],
  ["Design and professional services", "74"],
  ["Veterinary", "75"],
  ["Rental and leasing", "77"],
  ["Recruitment and staffing", "78"],
  ["Travel", "79"],
  ["Security", "80"],
  ["Cleaning and facilities", "81"],
  ["Business support", "82"],
  ["Public services", "84"],
  ["Education", "85"],
  ["Healthcare", "86"],
  ["Social care", "87 88"],
  ["Arts, sport and leisure", "90 91 92 93"],
  ["Charities and membership groups", "94"],
  ["Repair services", "95"],
  ["Personal services", "96"],
];

export interface Industry {
  slug: string;
  name: string;
}

const INDUSTRIES = DATA.map(([name]) => ({ slug: slugify(name), name }));
const BY_DIVISION = new Map(DATA.flatMap(([, codes], i) => codes.split(" ").map((c) => [c, INDUSTRIES[i]] as const)));
const BY_SLUG = new Map(INDUSTRIES.map((i) => [i.slug, i]));

/** UK employers for public lists. The register shows some to be recruiters,
 *  whatever their name says. */
export const LISTED_EMPLOYER = {
  ukEmployer: true,
  OR: [{ industry: null }, { industry: { not: slugify("Recruitment and staffing") } }],
};

export const industryBySlug = (slug: string | null | undefined) => (slug ? BY_SLUG.get(slug) ?? null : null);

/** Codes that say nothing about what a company does: dormant, head office,
 *  holding company, "other business support", "other service activities". */
const VAGUE = new Set(["99999", "99000", "74990", "70100", "64202", "64203", "64204", "64205", "64209", "82990", "96090"]);

export function industryFromSic(codes: string[]): Industry | null {
  const useful = codes.find((c) => /^\d{5}$/.test(c) && !VAGUE.has(c));
  return useful ? BY_DIVISION.get(useful.slice(0, 2)) ?? null : null;
}
