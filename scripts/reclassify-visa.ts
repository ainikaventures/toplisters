/**
 * Re-read visa sponsorship from every active advert (lib/classify/visa.ts).
 * Dry run by default.
 *
 * Usage:
 *   npm run reclassify-visa                      # preview: counts + 20 examples
 *   npm run reclassify-visa -- --apply           # write; saves the old values
 *   npm run reclassify-visa -- --revert <file>   # restore one --apply run
 */
import "dotenv/config";
import { appendFileSync, readFileSync } from "node:fs";
import { prisma } from "../lib/db";
import { visaColumns } from "../lib/classify/visa";

const PAGE = 1000;
const WRITE_BATCH = 50;

type Columns = ReturnType<typeof visaColumns>;
type Saved = { id: string } & Columns;

const name = (c: Pick<Columns, "visaSponsorship" | "visaConditional">) =>
  c.visaConditional ? "some roles" : c.visaSponsorship === true ? "offered" : c.visaSponsorship === false ? "not offered" : "unknown";

async function write(rows: Saved[]) {
  for (let i = 0; i < rows.length; i += WRITE_BATCH) {
    await prisma.$transaction(
      // updateMany: a row deleted meanwhile is skipped rather than an error.
      rows.slice(i, i + WRITE_BATCH).map(({ id, ...data }) => prisma.job.updateMany({ where: { id }, data })),
    );
  }
}

async function main() {
  const args = process.argv.slice(2);
  const revertAt = args.indexOf("--revert");
  if (revertAt >= 0) {
    const file = args[revertAt + 1];
    if (!file) throw new Error("--revert needs the file written by --apply");
    const rows = readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Saved);
    await write(rows);
    console.log(`✓ Restored ${rows.length} rows`);
    return;
  }
  const apply = args.includes("--apply");
  const file = `visa-backfill-${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl`;

  let scanned = 0;
  let changed = 0;
  let seen = 0;
  const moves = new Map<string, number>();
  const samples: string[] = [];
  let cursor = "";
  for (;;) {
    const jobs = await prisma.job.findMany({
      where: { isActive: true, id: { gt: cursor } },
      orderBy: { id: "asc" },
      take: PAGE,
      select: {
        id: true, title: true, companyName: true, descriptionText: true,
        visaSponsorship: true, visaConditional: true, visaEvidence: true,
      },
    });
    if (jobs.length === 0) break;
    cursor = jobs[jobs.length - 1].id;
    scanned += jobs.length;

    const before: Saved[] = [];
    const after: Saved[] = [];
    for (const j of jobs) {
      const next = visaColumns(j.descriptionText);
      if (
        next.visaSponsorship === j.visaSponsorship &&
        next.visaConditional === j.visaConditional &&
        next.visaEvidence === j.visaEvidence
      ) continue;
      before.push({ id: j.id, visaSponsorship: j.visaSponsorship, visaConditional: j.visaConditional, visaEvidence: j.visaEvidence });
      after.push({ id: j.id, ...next });
      const move = `${name(j)} → ${name(next)}`;
      moves.set(move, (moves.get(move) ?? 0) + 1);
      if (name(j) !== name(next)) {
        const line = `${j.title.slice(0, 55)} · ${j.companyName}\n      ${move}\n      ${next.visaEvidence?.slice(0, 180) ?? "(nothing in the advert)"}`;
        seen++;
        if (samples.length < 20) samples.push(line);
        else {
          const k = Math.floor(Math.random() * seen);
          if (k < 20) samples[k] = line;
        }
      }
    }
    changed += after.length;
    if (apply && after.length) {
      appendFileSync(file, before.map((b) => JSON.stringify(b)).join("\n") + "\n");
      await write(after);
    }
  }

  console.log(`Scanned ${scanned} active jobs`);
  console.log(`${apply ? "Updated" : "Would update"} ${changed} rows`);
  console.table(Object.fromEntries([...moves].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, { jobs: v }])));
  console.log("\nExamples:\n  " + samples.join("\n  "));
  if (apply && changed) console.log(`\nUndo with: npm run reclassify-visa -- --revert ${file}`);
  if (!apply) console.log("\nDry run: nothing was written. Add --apply to write.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
