import type { Metadata } from "next";
import Link from "next/link";
import { revalidatePath } from "next/cache";
import { AdminNav } from "../_components/AdminNav";
import { prisma } from "@/lib/db";
import { sweepVisaPhrases } from "@/lib/classify/visa-sweep";
import { VISA_REPORT_REASONS } from "@/lib/classify/visa-report";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Visa labels", robots: { index: false } };

async function resolveReport(form: FormData) {
  "use server";
  await prisma.visaReport.updateMany({
    where: { id: String(form.get("id") ?? ""), resolvedAt: null },
    data: { resolvedAt: new Date() },
  });
  revalidatePath("/admin/visa");
}

/** Reports from job seekers, plus an on-demand sweep for unread phrasings. */
export default async function VisaAdminPage({ searchParams }: { searchParams: { sweep?: string } }) {
  const [reports, sweep] = await Promise.all([
    prisma.visaReport.findMany({
      where: { resolvedAt: null },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { job: { select: { id: true, title: true, companyName: true } } },
    }),
    searchParams.sweep ? sweepVisaPhrases() : null,
  ]);
  const heading = "mb-2 text-[11px] font-semibold uppercase tracking-wide text-foreground/60";

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-4xl px-6 py-10">
        <AdminNav />
        <h1 className="mb-6 text-3xl font-semibold tracking-tight">Visa labels</h1>

        <h2 className={heading}>Open reports ({reports.length})</h2>
        {reports.length === 0 ? <p className="text-sm text-foreground/60">None.</p> : null}
        <ul className="divide-y divide-foreground/10">
          {reports.map((r) => (
            <li key={r.id} className="flex items-start gap-4 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <Link href={`/job/${r.job.id}`} className="font-medium hover:underline">
                  {r.job.title} · {r.job.companyName}
                </Link>
                <p className="text-foreground/70">
                  {VISA_REPORT_REASONS[r.reason] ?? r.reason} (page said: {r.shownClaim})
                </p>
                {r.details ? <p className="mt-1 break-words">{r.details}</p> : null}
              </div>
              <form action={resolveReport}>
                <input type="hidden" name="id" value={r.id} />
                <button className="rounded-md border border-foreground/20 px-2 py-1 text-xs hover:bg-muted">Mark checked</button>
              </form>
            </li>
          ))}
        </ul>

        <h2 className={`${heading} mt-10`}>Phrases the rules can&apos;t read</h2>
        {sweep ? (
          <>
            <p className="mb-2 text-sm text-foreground/60">
              {sweep.scanned.toLocaleString()} newest adverts that mention visas but have no label.
            </p>
            <ul className="divide-y divide-foreground/10">
              {sweep.phrases.slice(0, 100).map((p) => (
                <li key={p.jobId + p.sentence} className="flex gap-4 py-2 text-sm">
                  <span className="w-10 shrink-0 text-right tabular-nums text-foreground/60">{p.count}</span>
                  <Link href={`/job/${p.jobId}`} className="min-w-0 break-words hover:underline">
                    {p.sentence} <span className="text-foreground/60">({p.company})</span>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <Link href="/admin/visa?sweep=1" className="rounded-md border border-foreground/20 px-3 py-1.5 text-sm hover:bg-muted">
            Run sweep
          </Link>
        )}
      </div>
    </div>
  );
}
