/**
 * Check employers against Companies House, using its free monthly file of every
 * live UK company (no key needed). The file is streamed, never stored.
 *
 * A company is confirmed by the registration number on its own website, or by
 * an exact name. Schools, councils, NHS trusts and many charities are not on
 * this register, so "not found" never means "not real".
 */
import { Readable } from "node:stream";
import { createInterface } from "node:readline";
import { createInflateRaw } from "node:zlib";
import { prisma } from "@/lib/db";
import { loadUkPlaces } from "@/lib/uk/places";
import { industryFromSic } from "./industries";
import { companyKey } from "./names";
import { parseRegistered, pickRegistered, searchableKeys, type Registered } from "./registry-match";

const INDEX_URL = "https://download.companieshouse.gov.uk/en_output.html";

/** Lines of the single file inside a zip, read as it downloads. */
async function* zipLines(url: string): AsyncGenerator<string> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Companies House file returned ${res.status}`);
  const inflate = createInflateRaw();
  const source = Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]);
  let head: Buffer | null = Buffer.alloc(0);
  source.on("error", (e) => inflate.destroy(e));
  source.on("data", (chunk: Buffer) => {
    if (head) {
      head = Buffer.concat([head, chunk]);
      if (head.length < 30) return;
      const start = 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
      if (head.length < start) return;
      chunk = head.subarray(start);
      head = null;
    }
    if (!inflate.write(chunk)) {
      source.pause();
      inflate.once("drain", () => source.resume());
    }
  });
  source.on("end", () => inflate.end());
  for await (const line of createInterface({ input: inflate, crlfDelay: Infinity })) yield line;
}

export async function checkRegistry({ save = true, files = Infinity } = {}) {
  const employers = await prisma.company.findMany({
    where: { ukEmployer: true },
    select: { id: true, name: true, companyNames: true, siteNumbers: true, companyNumber: true, locations: { select: { county: true } } },
  });
  const byKey = new Set(employers.flatMap(searchableKeys));
  const numbers = new Set(employers.flatMap((e) => [...e.siteNumbers, ...(e.companyNumber ? [e.companyNumber] : [])]));
  const foundNumber = new Map<string, Registered>();
  const foundKey = new Map<string, Registered[]>();

  const page = await (await fetch(INDEX_URL)).text();
  const urls = [...new Set(page.match(/BasicCompanyData-[\d-]+-part\d+_\d+\.zip/g) ?? [])];
  if (urls.length === 0) throw new Error("No Companies House files listed");
  let read = 0;
  for (const file of urls.slice(0, files)) {
    for await (const line of zipLines(`https://download.companieshouse.gov.uk/${file}`)) {
      const start = line.match(/^"((?:[^"]|"")*)","([A-Z0-9]{8})"/);
      if (!start) continue;
      read++;
      const key = companyKey(start[1]);
      const wantedName = byKey.has(key);
      const wantedNumber = numbers.has(start[2]);
      if (!wantedName && !wantedNumber) continue;
      const r = parseRegistered(line);
      if (!r) continue;
      if (wantedNumber) foundNumber.set(r.number, r);
      if (wantedName) foundKey.set(key, [...(foundKey.get(key) ?? []), r]);
    }
  }
  // A short file would wrongly mark companies as not found.
  if (files === Infinity && read < 3_000_000) throw new Error(`Companies House file looks incomplete: ${read} companies`);

  const stats = { employers: employers.length, read, confirmed: 0, byNumber: 0, notActive: 0 };
  const now = new Date();
  const places = await loadUkPlaces();
  for (const e of employers) {
    const byNumber = e.siteNumbers.flatMap((n) => foundNumber.get(n) ?? []);
    const byName = searchableKeys(e).flatMap((k) => foundKey.get(k) ?? []);
    const r = pickRegistered(e, byNumber, [...new Map(byName.map((x) => [x.number, x])).values()], (town) => {
      const county = places.named(town)?.county.slug;
      return county != null && e.locations.some((l) => l.county === county);
    });
    if (r) {
      stats.confirmed++;
      if (byNumber.includes(r)) stats.byNumber++;
      if (!r.status.startsWith("Active")) stats.notActive++;
    }
    if (!save) continue;
    await prisma.company.update({
      where: { id: e.id },
      data: {
        registryCheckedAt: now,
        companyNumber: r?.number ?? null,
        legalName: r?.name ?? null,
        registeredStatus: r?.status ?? null,
        sicCodes: r?.sic ?? [],
        industry: r ? industryFromSic(r.sic)?.slug ?? null : null,
      },
    });
  }
  return stats;
}
