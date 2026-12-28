import { test } from "node:test";
import assert from "node:assert/strict";
import {
  archiveReason, DAY, hasPage, importState, isSteady, nextHealth, timeOnSite, unusuallyLarge, type LiveJob,
} from "../lib/jobs/archive-rules";
import { boardIds } from "../lib/sources/utils";

const now = new Date("2026-12-28T12:00:00Z");
const ago = (days: number) => new Date(now.getTime() - days * DAY);
const steady = new Set(["reed"]);
const job = (over: Partial<LiveJob> = {}): LiveJob => ({
  source: "greenhouse", board: "stripe", missedFetches: 0, lastSeenAt: now, closingDate: null,
  isUserSubmitted: false, firstSeenAt: ago(10), createdAt: ago(10), ...over,
});
const reason = (over: Partial<LiveJob>, ok = steady) => archiveReason(job(over), now, ok);

test("a job is archived after 60 days on Toplisters, even if still open at source", () => {
  assert.equal(reason({ firstSeenAt: ago(60) }), null);
  assert.equal(reason({ firstSeenAt: ago(61) }), "age");
});

test("older rows without a first-seen date use the creation date", () => {
  assert.equal(reason({ firstSeenAt: null, createdAt: ago(61) }), "age");
  assert.equal(reason({ firstSeenAt: ago(5), createdAt: ago(90) }), null); // approved long after it was sent in
});

test("a job closes only after several full fetches without it", () => {
  assert.equal(reason({ missedFetches: 2, lastSeenAt: ago(2) }), null);
  assert.equal(reason({ missedFetches: 3, lastSeenAt: ago(0.5) }), null);
  assert.equal(reason({ missedFetches: 3, lastSeenAt: ago(1.1) }), "closed");
});

test("closing date: the closing day itself still counts", () => {
  assert.equal(reason({ closingDate: ago(0.5) }), null);
  assert.equal(reason({ closingDate: ago(1.5) }), "closing_date");
});

test("a source outage archives nothing", () => {
  // The company's board is down: no successful fetch, so no misses are counted.
  assert.equal(reason({ lastSeenAt: ago(45), firstSeenAt: ago(50) }), null);
  // A partial feed is down.
  const partial = { source: "reed", board: null, lastSeenAt: ago(45), firstSeenAt: ago(50) };
  const down = { okSince: ago(200), lastOkAt: ago(45) };
  assert.equal(isSteady(down, now), false);
  assert.equal(reason(partial, new Set()), null);
  // The first fetch after the outage must not archive everything it didn't list.
  assert.equal(isSteady(nextHealth(down, now), now), false);
});

test("a partial feed that kept working drops jobs unseen for 30 days", () => {
  let health = nextHealth(null, ago(31));
  for (let d = 30; d >= 0; d--) health = nextHealth(health, ago(d));
  assert.equal(isSteady(health, now), true);
  assert.equal(reason({ source: "reed", board: null, lastSeenAt: ago(31), firstSeenAt: ago(40) }), "not_seen");
  assert.equal(reason({ source: "reed", board: null, lastSeenAt: ago(29), firstSeenAt: ago(40) }), null);
  assert.equal(reason({ source: "user", board: null, isUserSubmitted: true, lastSeenAt: ago(40), firstSeenAt: ago(40) }, new Set(["user"])), null);
});

test("an unusually large share stops the run", () => {
  assert.equal(unusuallyLarge(300, 1000), true);
  assert.equal(unusuallyLarge(150, 1000), false);
  assert.equal(unusuallyLarge(5, 8), false); // small sources change a lot
});

test("re-importing never revives an old, expired or unapproved job", () => {
  const row = {
    isActive: false, moderationStatus: "approved", archiveReason: "closed" as string | null,
    closingDate: null as Date | null, firstSeenAt: ago(20), createdAt: ago(20),
  };
  assert.deepEqual(importState(row, now), { isActive: true, archivedAt: null, archiveReason: null });
  assert.deepEqual(importState({ ...row, archiveReason: "age" }, now), {});
  assert.deepEqual(importState({ ...row, firstSeenAt: ago(61) }, now), {});
  assert.deepEqual(importState({ ...row, closingDate: ago(3) }, now), {});
  assert.deepEqual(importState({ ...row, moderationStatus: "rejected" }, now), {});
  assert.deepEqual(importState({ ...row, moderationStatus: "pending" }, now), {});
});

test("first seen is never part of what an import writes", () => {
  assert.ok(!("firstSeenAt" in importState({ isActive: false, moderationStatus: "approved", archiveReason: null, closingDate: null, firstSeenAt: ago(1), createdAt: ago(1) }, now)));
});

test("only boards that answered with jobs can count misses", () => {
  // fetch() leaves out boards that failed; an empty board adds no items.
  const boards = boardIds([{ slug: "stripe", job: { id: 1 } }, { slug: "stripe", job: { id: 2 } }]);
  assert.deepEqual([...boards], [["stripe", ["1", "2"]]]);
  assert.equal(boardIds([]).size, 0);
  assert.equal(boardIds(undefined).size, 0);
});

test("archived pages: kept, except Adzuna and unapproved posts", () => {
  const row = { isActive: false, moderationStatus: "approved", source: "greenhouse" };
  assert.equal(hasPage(row), true);
  assert.equal(hasPage({ ...row, source: "adzuna" }), false);
  assert.equal(hasPage({ ...row, source: "adzuna", isActive: true }), true);
  assert.equal(hasPage({ ...row, moderationStatus: "pending" }), false);
});

test("time on site", () => {
  const at = (d: number) => timeOnSite({ firstSeenAt: ago(d), createdAt: ago(d) }, now);
  assert.equal(at(12.4), "On Toplisters for 12 days");
  assert.equal(at(1), "On Toplisters for 1 day");
  assert.equal(at(0.3), "Added to Toplisters today");
});
