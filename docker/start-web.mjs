// Web container start: update the database, then serve. New code must never run
// against an old database (that caused the errors of 28 December 2026).
import { spawnSync } from "node:child_process";
import pg from "pg";
import { pendingMigrations } from "../lib/pending-migrations.mjs";

const migrate = spawnSync("node_modules/.bin/prisma", ["migrate", "deploy"], { stdio: "inherit" });
if (migrate.status !== 0) {
  // A newer release's failed migration must not stop this one from restarting,
  // so only refuse to start if something this build needs is missing.
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  try {
    await client.connect();
    const pending = await pendingMigrations(async (sql) => (await client.query(sql)).rows);
    if (pending.length) throw new Error(`database is missing: ${pending.join(", ")}`);
    console.error("[start] migrate failed, but the database has everything this build needs");
  } catch (error) {
    console.error("[start] not starting:", error instanceof Error ? error.message : error);
    process.exit(1);
  } finally {
    await client.end().catch(() => {});
  }
}

await import("../server.js");
