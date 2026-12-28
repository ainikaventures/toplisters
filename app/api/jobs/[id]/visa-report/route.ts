import { NextResponse, type NextRequest } from "next/server";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";
import { redis } from "@/lib/jobs/queue";
import { detectVisaSponsorshipDetail } from "@/lib/classify/visa";
import { VISA_REPORT_REASONS } from "@/lib/classify/visa-report";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_PER_DAY = 10;

/** Per-visitor daily cap. The hashed address lives in Redis for a day and is
 *  never stored with the report. Fails open, like the API limiter. */
async function overLimit(request: NextRequest): Promise<boolean> {
  const ip = request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0].trim();
  if (!ip) return false;
  const key = `visareport:${createHash("sha256").update(ip).digest("hex").slice(0, 32)}`;
  const check = async () => {
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, 86_400);
    return count > MAX_PER_DAY;
  };
  // The shared client queues commands forever while Redis is down, so cap the wait.
  const giveUp = new Promise<boolean>((resolve) => setTimeout(resolve, 1000, false));
  return Promise.race([check().catch(() => false), giveUp]);
}

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } },
): Promise<NextResponse> {
  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  if (form.get("website_url")) return NextResponse.json({ ok: true }); // honeypot

  const reason = String(form.get("reason") ?? "");
  if (!Object.hasOwn(VISA_REPORT_REASONS, reason)) {
    return NextResponse.json({ error: "Choose a reason." }, { status: 400 });
  }
  if (await overLimit(request)) {
    return NextResponse.json({ error: "Too many reports today." }, { status: 429 });
  }
  const job = await prisma.job.findUnique({
    where: { id: params.id },
    select: { id: true, descriptionText: true },
  });
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });

  await prisma.visaReport.create({
    data: {
      jobId: job.id,
      reason,
      details: String(form.get("details") ?? "").trim().slice(0, 500) || null,
      shownClaim: detectVisaSponsorshipDetail(job.descriptionText).claim,
    },
  });
  return NextResponse.json({ ok: true });
}
