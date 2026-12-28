import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { redis } from "@/lib/jobs/queue";
import { pendingMigrations } from "@/lib/pending-migrations.mjs";

/**
 * Liveness + dependency check (info/INFRASTRUCTURE.md §6).
 *
 * Pings Redis and checks Postgres has every migration this build needs, since
 * a reachable but outdated database still breaks pages. Returns 200 with
 * `status: "ok"` when both are fine, 503 with `status: "degraded"` and per-service
 * detail otherwise. Uptime-monitoring services should treat any non-200
 * as a page.
 *
 * Deliberately cheap — one small query and a Redis PING. Don't
 * grow this into a deep health probe (that's what /admin/bullmq + a
 * proper synthetic test are for).
 */
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  const [dbResult, redisResult] = await Promise.allSettled([
    pendingMigrations((sql) => prisma.$queryRawUnsafe(sql)),
    redis.ping(),
  ]);

  const pending = dbResult.status === "fulfilled" ? dbResult.value : [];
  const db = dbResult.status !== "fulfilled" ? "down" : pending.length ? "outdated" : "ok";
  if (pending.length) console.error("[health] database is missing:", pending.join(", "));
  const redisOk =
    redisResult.status === "fulfilled" && redisResult.value === "PONG";
  const overall = db === "ok" && redisOk ? "ok" : "degraded";

  return NextResponse.json(
    {
      status: overall,
      db,
      redis: redisOk ? "ok" : "down",
      timestamp: new Date().toISOString(),
    },
    {
      status: overall === "ok" ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
