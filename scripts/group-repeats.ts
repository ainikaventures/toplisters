/**
 * Group repeated adverts (lib/classify/repeats.ts). Dry run by default.
 * Run after backfill-salaries: jobs with different pay are never grouped.
 *
 *   npm run group-repeats                # preview: counts + 20 examples
 *   npm run group-repeats -- --apply     # write group ids
 *   npm run group-repeats -- --clear     # undo: every advert is its own card again
 */
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { prisma } from "../lib/db";
import { fingerprint, repeatKey, sameAdvert, type Fingerprint } from "../lib/classify/repeats";

const PAGE = 1000;
const WRITE = 1000;

type Row = { id: string; key: string; groupId: string | null; changed: boolean };

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--clear")) {
    const n = await prisma.$executeRaw`UPDATE jobs SET group_id = NULL, repeat_key = NULL WHERE group_id IS NOT NULL OR repeat_key IS NOT NULL`;
    console.log(`✓ Cleared ${n} rows`);
    return;
  }
  const apply = args.includes("--apply");

  // Pass 1: keys only, so descriptions are loaded just for possible repeats.
  const byKey = new Map<string, Row[]>();
  let scanned = 0;
  for (let cursor = ""; ; ) {
    const jobs = await prisma.job.findMany({
      where: { isActive: true, id: { gt: cursor } },
      orderBy: { id: "asc" },
      take: PAGE,
      select: {
        id: true, title: true, companyName: true, countryCode: true, city: true, locationText: true, jobType: true,
        experienceLevel: true, salaryMin: true, salaryMax: true, salaryCurrency: true, salaryPeriod: true,
        repeatKey: true, groupId: true,
      },
    });
    if (jobs.length === 0) break;
    cursor = jobs[jobs.length - 1].id;
    scanned += jobs.length;
    for (const j of jobs) {
      const key = repeatKey({ ...j, descriptionText: "" });
      const same = j.repeatKey === key && j.groupId != null;
      const row = { id: j.id, key, groupId: same ? j.groupId : null, changed: !same };
      const list = byKey.get(key);
      if (list) list.push(row);
      else byKey.set(key, [row]);
    }
  }

  // Pass 2: compare descriptions within a key, and write.
  let pending: Row[] = [];
  let changed = 0;
  let groups = 0;
  let removed = 0;
  let seen = 0;
  const samples: string[] = [];
  const flush = async () => {
    if (!apply || pending.length === 0) return;
    await prisma.$executeRaw`
      UPDATE jobs SET repeat_key = v.key, group_id = v.grp
      FROM unnest(${pending.map((r) => r.id)}::text[], ${pending.map((r) => r.key)}::text[], ${pending.map((r) => r.groupId!)}::text[]) AS v(id, key, grp)
      WHERE jobs.id = v.id`;
    pending = [];
  };
  for (const rows of byKey.values()) {
    if (rows.length > 1) {
      const texts = new Map(
        (await prisma.job.findMany({
          where: { id: { in: rows.map((r) => r.id) } },
          select: { id: true, title: true, companyName: true, descriptionText: true, city: true, locationText: true },
        })).map((t) => [t.id, t]),
      );
      const found: { groupId: string; print: Fingerprint | null; ids: string[] }[] = [];
      // Already grouped rows first, so new ones join their groups.
      for (const r of rows.sort((a, b) => Number(a.changed) - Number(b.changed))) {
        const t = texts.get(r.id);
        const print = t ? fingerprint(t) : null;
        const g = found.find((f) => (r.groupId ? f.groupId === r.groupId : sameAdvert(f.print, print)));
        if (g) {
          r.groupId ??= g.groupId;
          g.ids.push(r.id);
        } else {
          r.groupId ??= randomUUID();
          found.push({ groupId: r.groupId, print, ids: [r.id] });
        }
      }
      for (const g of found.filter((f) => f.ids.length > 1)) {
        groups++;
        removed += g.ids.length - 1;
        seen++;
        const slot = samples.length < 20 ? samples.length : Math.floor(Math.random() * seen);
        if (slot < 20) {
          const members = g.ids.map((id) => texts.get(id)!);
          const titles = [...new Set(members.map((m) => m.title))].slice(0, 3).join(" / ");
          const places = [...new Set(members.map((m) => m.city ?? m.locationText))].slice(0, 8).join(", ");
          samples[slot] = `${members[0].companyName} · ${titles}\n      ${g.ids.length} cards → 1: ${places}`;
        }
      }
    }
    for (const r of rows) {
      if (!r.changed) continue;
      r.groupId ??= randomUUID();
      changed++;
      pending.push(r);
    }
    if (pending.length >= WRITE) await flush();
    if (!apply) pending = [];
  }
  await flush();
  // Rewriting this many rows slows the job lists until Postgres has tidied up.
  if (apply) await prisma.$executeRawUnsafe("VACUUM (ANALYZE) jobs");

  console.log(`Scanned ${scanned} active jobs`);
  console.log(`${apply ? "Updated" : "Would update"} ${changed} rows`);
  console.log(`${groups} groups of repeats; ${removed} fewer cards`);
  console.log("\nExamples:\n  " + samples.join("\n  "));
  console.log(apply ? "\nUndo with: npm run group-repeats -- --clear" : "\nDry run: nothing was written. Add --apply to write.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
