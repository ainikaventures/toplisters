import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { pendingMigrations } from "../lib/pending-migrations.mjs";

const all = readdirSync("prisma/migrations").filter((n) => /^\d/.test(n)).sort();
const applied = (names: string[]) => async () => names.map((migration_name) => ({ migration_name }));

test("reports what the database is missing", async () => {
  assert.deepEqual(await pendingMigrations(applied(all)), []);
  assert.deepEqual(await pendingMigrations(applied(all.slice(0, -1))), all.slice(-1));
});

test("an older build is fine with a newer database", async () => {
  assert.deepEqual(await pendingMigrations(applied([...all, "20990101000000_later"])), []);
});
