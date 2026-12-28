// Plain JS: also run by docker/start-web.mjs, outside the Next build.
import { readdirSync } from "node:fs";
import { join } from "node:path";

/**
 * Migrations this build ships that the database hasn't finished. Anything here
 * means pages can fail on missing columns.
 *
 * @param {(sql: string) => Promise<unknown[]>} query
 * @param {string} [dir]
 * @returns {Promise<string[]>}
 */
export async function pendingMigrations(query, dir = join(process.cwd(), "prisma", "migrations")) {
  const shipped = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  const rows = /** @type {{ migration_name: string }[]} */ (
    await query("SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL")
  );
  const done = new Set(rows.map((r) => r.migration_name));
  return shipped.filter((name) => !done.has(name));
}
