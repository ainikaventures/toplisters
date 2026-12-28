/**
 * Clear guessed "full-time" labels on aggregator jobs. Older imports stored
 * full-time whenever the source said nothing, and we can't tell those apart, so
 * the label stays only where the advert states it. Employer feeds are fully
 * re-imported and correct themselves. Dry run by default.
 *
 *   npm run reset-job-types                      # preview: counts + 20 examples
 *   npm run reset-job-types -- --apply           # write; saves the changed ids
 *   npm run reset-job-types -- --revert <file>   # back to full-time
 */
import "dotenv/config";
import { appendFileSync, readFileSync } from "node:fs";
import { prisma } from "../lib/db";
import { sourceType } from "../lib/api/sources";
import { statedJobType } from "../lib/classify/job-type";

const PAGE = 1000;

async function main() {
  const args = process.argv.slice(2);
  const revertAt = args.indexOf("--revert");
  if (revertAt >= 0) {
    const file = args[revertAt + 1];
    if (!file) throw new Error("--revert needs the file written by --apply");
    const ids = readFileSync(file, "utf8").split("\n").filter(Boolean);
    let n = 0;
    for (let i = 0; i < ids.length; i += PAGE)
      n += (await prisma.job.updateMany({ where: { id: { in: ids.slice(i, i + PAGE) } }, data: { jobType: "full_time" } })).count;
    console.log(`✓ Restored ${n} rows`);
    return;
  }
  const apply = args.includes("--apply");
  const file = `job-type-backfill-${new Date().toISOString().replace(/[:.]/g, "-")}.txt`;
  const sources = (await prisma.job.groupBy({ by: ["source"], where: { isUserSubmitted: false } }))
    .map((s) => s.source)
    .filter((s) => sourceType(s) !== "direct");

  let scanned = 0;
  let seen = 0;
  const moves: Record<string, number> = {};
  const samples: string[] = [];
  for (let cursor = ""; ; ) {
    const jobs = await prisma.job.findMany({
      where: { isActive: true, isUserSubmitted: false, jobType: "full_time", source: { in: sources }, id: { gt: cursor } },
      orderBy: { id: "asc" },
      take: PAGE,
      select: { id: true, title: true, companyName: true, source: true, descriptionText: true },
    });
    if (jobs.length === 0) break;
    cursor = jobs[jobs.length - 1].id;
    scanned += jobs.length;
    const byType = new Map<ReturnType<typeof statedJobType>, string[]>();
    for (const j of jobs) {
      const type = statedJobType(j.title, j.descriptionText);
      const move = `${j.source}: full_time → ${type ?? "unknown"}`;
      moves[move] = (moves[move] ?? 0) + 1;
      if (type === "full_time") continue;
      byType.set(type, [...(byType.get(type) ?? []), j.id]);
      const slot = seen < 20 ? seen : Math.floor(Math.random() * (seen + 1));
      seen++;
      if (slot < 20) samples[slot] = `${j.title.slice(0, 60)} · ${j.companyName}: full_time → ${type ?? "unknown"}`;
    }
    if (!apply) continue;
    for (const [type, ids] of byType) {
      appendFileSync(file, ids.join("\n") + "\n");
      await prisma.job.updateMany({ where: { id: { in: ids } }, data: { jobType: type ?? "unknown" } });
    }
  }
  console.log(`Scanned ${scanned} aggregator jobs marked full-time`);
  console.log(`${apply ? "Updated" : "Would update"} ${seen} rows`);
  console.table(moves);
  console.log("\nExamples:\n  " + samples.join("\n  "));
  if (apply && seen) console.log(`\nUndo with: npm run reset-job-types -- --revert ${file}`);
  if (!apply) console.log("\nDry run: nothing was written. Add --apply to write.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
