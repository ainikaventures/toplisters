/**
 * Review visa labels. Read-only, except "resolve".
 *   npm run visa-review -- sample   # 50 random labelled UK jobs, as CSV
 *   npm run visa-review -- sweep    # unread visa phrasings, most common first
 *   npm run visa-review -- reports  # open reports from job seekers
 *   npm run visa-review -- resolve <report id>
 */
import "dotenv/config";
import { prisma } from "../lib/db";
import { Prisma } from "../lib/generated/prisma/client";
import { VISA_REPORT_REASONS } from "../lib/classify/visa-report";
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
  } else if (mode === "reports") {
    const reports = await prisma.visaReport.findMany({
      where: { resolvedAt: null },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { job: { select: { title: true, companyName: true } } },
    });
    console.log(`${reports.length} open reports (newest 50 at most)\n`);
    for (const r of reports) {
      console.log(`${r.id}  ${r.job.title} (${r.job.companyName})`);
      console.log(`  ${VISA_REPORT_REASONS[r.reason] ?? r.reason}; page said: ${r.shownClaim}`);
      // JSON quoting keeps control characters typed by strangers off the terminal.
      if (r.details) console.log(`  ${JSON.stringify(r.details)}`);
      console.log(`  ${SITE}/job/${r.jobId}\n`);
    }
  } else if (mode === "resolve") {
    const { count } = await prisma.visaReport.updateMany({
      where: { id: process.argv[3] ?? "", resolvedAt: null },
      data: { resolvedAt: new Date() },
    });
    console.log(count ? "Marked as checked." : "No open report with that id.");
  } else {
    throw new Error("Use: npm run visa-review -- sample | sweep | reports | resolve <id>");
  }
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
