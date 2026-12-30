/**
 * Jobs straight from employers. The worker imports on a schedule; hiding copies
 * from aggregators only starts once you run `hide`.
 *
 *   npm run company-jobs -- import [--limit 200] [--company <slug>] [--dry]
 *   npm run company-jobs -- hide --dry   # what would be hidden
 *   npm run company-jobs -- hide         # hide, and keep doing so daily
 *   npm run company-jobs -- show         # undo: show them all again
 */
import "dotenv/config";
import { prisma } from "../lib/db";
import { importCompanyJobs } from "../lib/companies/jobs";
import { replaceCopies, showCopies } from "../lib/jobs/replaced";

const args = process.argv.slice(2);
const dry = args.includes("--dry");
const value = (flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);

async function main() {
  switch (args[0]) {
    case "import":
      console.log(await importCompanyJobs(Number(value("--limit")) || 200, { save: !dry, slug: value("--company"), log: console.log }));
      break;
    case "hide": {
      const { heldBack, ...stats } = await replaceCopies({ save: !dry });
      console.log(dry ? "Dry run, nothing changed:" : "Done:", stats);
      console.log(`${heldBack.length} left alone because we have too few of their own jobs yet`);
      console.table(heldBack.sort((a, b) => b.copies - a.copies).slice(0, 20));
      break;
    }
    case "show":
      console.log(await showCopies());
      break;
    default:
      console.error("Use: import | hide | show");
      process.exitCode = 1;
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
