/**
 * Archive jobs that are over 60 days old here or closed at source. Dry run by
 * default. The first --apply also switches on the scheduled archive, and labels
 * jobs that older code had already hidden. Unlike the schedule, this has no
 * "unusually large" stop, so read the preview first.
 *
 *   npm run archive-jobs                     # preview: counts + 20 examples
 *   npm run archive-jobs -- --apply          # write; prints the undo command
 *   npm run archive-jobs -- --revert <time>  # undo that run
 */
import "dotenv/config";
import { prisma } from "../lib/db";
import { archive, planArchive } from "../lib/jobs/archive";
import { DAY, ERASE_AFTER_DAYS, firstSeen, NO_ARCHIVE_SOURCES } from "../lib/jobs/archive-rules";

const day = (d: Date) => d.toISOString().slice(0, 10);

async function revert(at: string) {
  const archivedAt = new Date(at);
  if (Number.isNaN(archivedAt.getTime())) throw new Error("--revert needs the time printed by --apply");
  // Erased adverts (title "") can't come back.
  const where = { archivedAt, title: { not: "" } };
  const data = { archivedAt: null, archiveReason: null };
  const hidden = await prisma.job.updateMany({ where: { ...where, archiveReason: "earlier" }, data });
  const live = await prisma.job.updateMany({ where, data: { ...data, isActive: true } });
  console.log(`✓ ${live.count} jobs live again, ${hidden.count} back to hidden without a label`);
}

async function main() {
  const args = process.argv.slice(2);
  const revertAt = args.indexOf("--revert");
  if (revertAt >= 0) {
    if (!args[revertAt + 1]) throw new Error("--revert needs the time printed by --apply");
    return revert(args[revertAt + 1]);
  }
  const apply = args.includes("--apply");
  const now = new Date();

  const firstRun = !(await prisma.job.findFirst({ where: { archivedAt: { not: null } }, select: { id: true } }));
  const plans = await planArchive(now, { firstRun });
  const jobs = plans.flatMap((p) => p.jobs);
  const hidden = await prisma.job.findMany({
    where: { isActive: false, archivedAt: null, moderationStatus: "approved" },
    select: { id: true, source: true },
  });

  const live = plans.reduce((n, p) => n + p.live, 0);
  console.log(`${apply ? "Archiving" : "Would archive"} ${jobs.length} of ${live} live jobs`);
  console.table(
    plans.map((p) => {
      const count = (r: string) => p.jobs.filter((j) => j.reason === r).length;
      return {
        source: p.source, live: p.live, "over 60 days": count("age"), closed: count("closed"),
        "closing date passed": count("closing_date"), "not seen for 30 days": count("not_seen"),
        "stays live": p.live - p.jobs.length,
      };
    }),
  );
  console.log(`${apply ? "Labelling" : "Would label"} ${hidden.length} jobs that were already hidden as archived`);
  const erasable =
    plans.filter((p) => NO_ARCHIVE_SOURCES.includes(p.source)).reduce((n, p) => n + p.jobs.length, 0) +
    hidden.filter((h) => NO_ARCHIVE_SOURCES.includes(h.source)).length;
  if (erasable)
    console.log(
      `${erasable} of these are from ${NO_ARCHIVE_SOURCES.join(", ")}, whose terms don't allow keeping closed jobs. ` +
        `Their advert text is erased for good ${ERASE_AFTER_DAYS} days after archiving.`,
    );

  const picks = [...jobs].sort(() => Math.random() - 0.5).slice(0, 20);
  const examples = await prisma.job.findMany({ where: { id: { in: picks.map((p) => p.id) } } });
  console.log("\nExamples (live → archived):");
  for (const { id, reason } of picks) {
    const j = examples.find((e) => e.id === id)!;
    const age = Math.floor((now.getTime() - firstSeen(j).getTime()) / DAY);
    console.log(
      `  ${j.title.slice(0, 55)} · ${j.companyName} · ${j.source}: ${reason} ` +
        `(first seen ${day(firstSeen(j))}, ${age} days; last seen ${day(j.lastSeenAt)})`,
    );
  }

  if (!apply) return console.log("\nDry run: nothing was written. Add --apply to write.");
  if (jobs.length + hidden.length === 0) return;
  console.log(`\nUndo with: npm run archive-jobs -- --revert ${now.toISOString()}`);
  const n =
    (await archive(jobs, now)) +
    (await archive(hidden.map((h) => ({ id: h.id, reason: "earlier" as const })), now, { onlyLive: false }));
  console.log(`\n✓ Updated ${n} rows`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
