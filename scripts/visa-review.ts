/**
 * Review visa labels. Read-only.
 *   npm run visa-review -- sample   # 50 random labelled UK jobs, as CSV
 *   npm run visa-review -- sweep    # unread visa phrasings, most common first
 */
import "dotenv/config";
import { prisma } from "../lib/db";
import { Prisma } from "../lib/generated/prisma/client";
import { sweepVisaPhrases } from "../lib/classify/visa-sweep";

const SITE = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://toplisters.xyz").replace(/\/$/, "");
const csv = (v: string) => `"${v.replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"`;

async function main() {
  const mode = process.argv[2];
  if (mode === "sweep") {
    const { scanned, phrases } = await sweepVisaPhrases();
    console.log(`Scanned ${scanned} adverts that mention visas but have no label\n`);
    for (const p of phrases.slice(0, 100)) console.log(`${String(p.count).padStart(4)}  ${p.sentence}  (${p.company})`);
  } else if (mode === "sample") {
    const rows = await prisma.$queryRaw<
      { id: string; title: string; company_name: string; label: string; visa_evidence: string }[]
    >(Prisma.sql`
      SELECT id, title, company_name, visa_evidence,
        CASE WHEN visa_conditional THEN 'some roles' WHEN visa_sponsorship THEN 'offered' ELSE 'not offered' END AS label
      FROM jobs
      WHERE is_active AND country_code = 'GB' AND visa_evidence IS NOT NULL
      ORDER BY random() LIMIT 50`);
    console.log("link,title,company,label,evidence,correct (y/n)");
    for (const r of rows) {
      console.log([`${SITE}/job/${r.id}`, r.title, r.company_name, r.label, r.visa_evidence, ""].map(csv).join(","));
    }
  } else {
    throw new Error("Use: npm run visa-review -- sample | sweep");
  }
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
