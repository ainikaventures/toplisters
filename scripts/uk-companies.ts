/**
 * Build UK company profiles. The worker does the same on a schedule.
 *
 *   npm run uk-companies -- find [--pages 3] [--dry]       # employers in every county, from Reed
 *   npm run uk-companies -- websites [--limit 300] [--dry] # website, careers page, hiring system
 *   npm run uk-companies -- registry [--dry]                 # check against Companies House
 *   npm run uk-companies -- sponsors                       # licensed sponsor register
 *   npm run uk-companies -- load [--dry]                    # licensed sponsors, onto the waiting list
 *   npm run uk-companies -- waiting [--limit 100] [--dry]   # find their careers pages (run registry first)
 *   npm run uk-companies -- website <slug> <url> [careers url]  # set by hand, for sites that block us
 *   npm run uk-companies -- status
 */
import "dotenv/config";
import { prisma } from "../lib/db";
import { findOnReed, findWebsites, markSponsors, saveFound } from "../lib/companies/uk";
import { checkCandidates, loadSponsorCandidates } from "../lib/companies/candidates";
import { checkRegistry } from "../lib/companies/registry";
import { COUNTIES } from "../lib/uk/counties";

const args = process.argv.slice(2);
const dry = args.includes("--dry");
const number = (flag: string, fallback: number) => Number(args[args.indexOf(flag) + 1 || args.length]) || fallback;

async function main() {
  switch (args[0]) {
    case "find": {
      const { jobs, failed, found } = await findOnReed(number("--pages", 3), console.log);
      console.log(`${jobs} adverts, ${failed} failed searches, ${found.size} employers`);
      console.log(dry ? [...found.values()].slice(0, 20).map((c) => c.name).join("\n") : await saveFound(found, "reed"));
      break;
    }
    case "websites":
      console.log(await findWebsites(number("--limit", 300), { save: !dry, log: console.log }));
      break;
    case "load":
      console.log(await loadSponsorCandidates({ save: !dry }));
      break;
    case "waiting":
      console.log(await checkCandidates(number("--limit", 100), { save: !dry }));
      break;
    case "website": {
      const [, slug, site, careers] = args;
      if (!slug || !site) throw new Error("Use: website <company slug> <url> [careers url]");
      const { name } = await prisma.company.update({
        where: { slug },
        data: { website: new URL(site).origin, careersUrl: careers ? new URL(careers).href : undefined, websiteCheckedAt: new Date() },
      });
      console.log(`✓ ${name}`);
      break;
    }
    case "registry":
      console.log(await checkRegistry({ save: !dry }));
      break;
    case "sponsors":
      console.log(await markSponsors());
      break;
    case "status": {
      const uk = { ukEmployer: true };
      const [companies, checked, website, careers, registered, platforms, counties] = await Promise.all([
        prisma.company.count({ where: uk }),
        prisma.company.count({ where: { ...uk, websiteCheckedAt: { not: null } } }),
        prisma.company.count({ where: { ...uk, website: { not: null } } }),
        prisma.company.count({ where: { ...uk, careersUrl: { not: null } } }),
        prisma.company.count({ where: { ...uk, companyNumber: { not: null } } }),
        prisma.company.groupBy({ by: ["hiringPlatform"], where: { ...uk, hiringPlatform: { not: null } }, _count: true }),
        prisma.companyLocation.groupBy({ by: ["county"], _count: true }),
      ]);
      const waiting = await prisma.employerCandidate.groupBy({ by: ["outcome"], where: { priority: { gte: 0 } }, _count: true });
      console.log("Sponsor waiting list:", Object.fromEntries(waiting.map((w) => [w.outcome ?? "to check", w._count])));
      console.log({ companies, checked, website, careers, registered });
      console.table(platforms.sort((a, b) => b._count - a._count).map((p) => ({ system: p.hiringPlatform, companies: p._count })));
      const have = new Map(counties.map((c) => [c.county, c._count]));
      console.log("Counties with no company yet:", COUNTIES.filter((c) => !have.has(c.slug)).map((c) => c.name).join(", ") || "none");
      break;
    }
    default:
      console.error("Use: find | load | websites | waiting | website | registry | sponsors | status");
      process.exitCode = 1;
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
