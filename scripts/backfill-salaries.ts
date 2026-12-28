/**
 * Backfill verified salaries (pay_* columns) for active jobs stored before
 * lib/salary.ts existed. Dry run by default.
 *
 * Usage:
 *   npm run backfill-salaries                      # preview: counts + 20 examples
 *   npm run backfill-salaries -- --apply           # write; saves the changed ids
 *   npm run backfill-salaries -- --revert <file>   # undo one --apply run
 *
 * The original salary_* columns are never modified. Rows that already have a
 * pay amount (re-imported since the deploy) are skipped, so it is safe to
 * re-run. Descriptions + amounts are all it needs: no source is called.
 */

import "dotenv/config";
import { appendFileSync, readFileSync } from "node:fs";
import { prisma } from "../lib/db";
import { JSON_LD_SITES } from "../lib/sources/jsonld/sites";
import { salaryLabel } from "../lib/format";
import { resolveSalary, type ResolvedSalary, type SalaryPeriod } from "../lib/salary";

const PAGE = 1000;
const WRITE_BATCH = 50;
const JSON_LD_NAMES = new Set(JSON_LD_SITES.map((s) => s.name));

const EMPTY = {
  salaryMin: null, salaryMax: null, salaryCurrency: null, salaryPeriod: null,
  salaryPeriodSource: null, salaryAnnualUsdMin: null, salaryAnnualUsdMax: null,
};

/** The stored period, only where the source really stated it. */
function trustedPeriod(source: string, period: SalaryPeriod | null): SalaryPeriod | null {
  if (source === "user") return period; // the form was labelled "yr"
  // JSON-LD sites state a unit, but weekly pay used to be saved as monthly.
  if (JSON_LD_NAMES.has(source)) return period === "monthly" ? null : period;
  return null;
}

async function revert(file: string) {
  const ids = readFileSync(file, "utf8").split("\n").filter(Boolean);
  for (let i = 0; i < ids.length; i += PAGE) {
    await prisma.job.updateMany({ where: { id: { in: ids.slice(i, i + PAGE) } }, data: EMPTY });
  }
  console.log(`✓ Cleared backfilled salary on ${ids.length} rows`);
}

async function main() {
  const args = process.argv.slice(2);
  const revertAt = args.indexOf("--revert");
  if (revertAt >= 0) {
    const file = args[revertAt + 1];
    if (!file) throw new Error("--revert needs the id file written by --apply");
    return revert(file);
  }
  const apply = args.includes("--apply");
  const idFile = `salary-backfill-${new Date().toISOString().replace(/[:.]/g, "-")}.ids`;

  let scanned = 0;
  let affected = 0;
  const bySource = new Map<string, { before: number; after: number }>();
  const samples: string[][] = [[], []]; // [shown after, hidden after]
  let cursor = "";

  for (;;) {
    const jobs = await prisma.job.findMany({
      where: { isActive: true, id: { gt: cursor }, salaryMin: null, salaryMax: null },
      orderBy: { id: "asc" },
      take: PAGE,
      select: {
        id: true, source: true, title: true, descriptionText: true, countryCode: true,
        legacySalaryMin: true, legacySalaryMax: true,
        legacySalaryCurrency: true, legacySalaryPeriod: true,
      },
    });
    if (jobs.length === 0) break;
    cursor = jobs[jobs.length - 1].id;
    scanned += jobs.length;

    const updates: { id: string; data: ResolvedSalary }[] = [];
    for (const j of jobs) {
      const hadAmount = Boolean(j.legacySalaryMin || j.legacySalaryMax);
      const next = resolveSalary({
        salaryMin: j.legacySalaryMin,
        salaryMax: j.legacySalaryMax,
        salaryCurrency: j.legacySalaryCurrency,
        salaryPeriod: trustedPeriod(j.source, j.legacySalaryPeriod),
        title: j.title,
        descriptionText: j.descriptionText,
        countryCode: j.countryCode === "ZZ" ? null : j.countryCode,
      });
      if (!hadAmount && !next.salaryPeriod) continue;
      updates.push({ id: j.id, data: next });

      const s = bySource.get(j.source) ?? { before: 0, after: 0 };
      if (hadAmount) s.before++;
      if (next.salaryPeriod) s.after++;
      bySource.set(j.source, s);

      const before = hadAmount
        ? `${j.legacySalaryCurrency ?? "?"} ${j.legacySalaryMin ?? "–"}–${j.legacySalaryMax ?? "–"} ${j.legacySalaryPeriod ?? "?"}`
        : "none";
      const bucket = samples[next.salaryPeriod ? 0 : 1];
      const line = `[${j.source}] ${j.title.slice(0, 60)}\n      before: ${before}\n      after:  ${salaryLabel(next) ?? "hidden (period unknown)"}`;
      // Reservoir sample, so examples come from the whole table.
      const seen = ++counts[next.salaryPeriod ? 0 : 1];
      if (bucket.length < 10) bucket.push(line);
      else {
        const k = Math.floor(Math.random() * seen);
        if (k < 10) bucket[k] = line;
      }
    }
    affected += updates.length;

    if (apply) {
      for (let i = 0; i < updates.length; i += WRITE_BATCH) {
        const chunk = updates.slice(i, i + WRITE_BATCH);
        appendFileSync(idFile, chunk.map((u) => u.id).join("\n") + "\n");
        await prisma.$transaction(
          chunk.map((u) => prisma.job.update({ where: { id: u.id }, data: u.data })),
        );
      }
    }
  }

  console.log(`Scanned ${scanned} active jobs without a verified salary`);
  console.log(`${apply ? "Updated" : "Would update"} ${affected} rows`);
  console.table(
    Object.fromEntries(
      [...bySource].map(([k, v]) => [k, { "had salary": v.before, "will show": v.after }]),
    ),
  );
  console.log("\nExamples that will show a salary:\n  " + samples[0].join("\n  "));
  console.log("\nExamples that will show none:\n  " + samples[1].join("\n  "));
  if (apply && affected) console.log(`\nUndo with: npm run backfill-salaries -- --revert ${idFile}`);
  if (!apply) console.log("\nDry run: nothing was written. Add --apply to write.");
}

const counts = [0, 0];

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
