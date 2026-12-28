"use client";

import { useState } from "react";
import { VISA_REPORT_REASONS } from "@/lib/classify/visa-report";

export function ReportVisa({ jobId }: { jobId: string }) {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setState("sending");
    try {
      const res = await fetch(`/api/jobs/${jobId}/visa-report`, {
        method: "POST",
        body: new FormData(event.currentTarget),
      });
      setState(res.ok ? "sent" : "error");
    } catch {
      setState("error");
    }
  }

  if (state === "sent") {
    return <p role="status" className="mt-3 text-foreground/70">Thank you. We&apos;ll check this advert.</p>;
  }

  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-xs text-foreground/70 underline underline-offset-2 hover:text-foreground">
        Report wrong visa information
      </summary>
      <form onSubmit={submit} className="mt-3 flex max-w-md flex-col gap-3">
        <label className="flex flex-col gap-1">
          What is wrong?
          <select name="reason" required defaultValue="" className="rounded-md border border-foreground/20 bg-background px-3 py-2">
            <option value="" disabled>Choose…</option>
            {Object.entries(VISA_REPORT_REASONS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          Details (optional, please don&apos;t include personal information)
          <textarea name="details" rows={2} maxLength={500} className="rounded-md border border-foreground/20 bg-background px-3 py-2" />
        </label>
        <input type="text" name="website_url" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
        <button
          type="submit"
          disabled={state === "sending"}
          className="self-start rounded-md bg-foreground px-3 py-1.5 font-medium text-background disabled:opacity-60"
        >
          {state === "sending" ? "Sending…" : "Send report"}
        </button>
        {state === "error" ? (
          <p role="alert" className="text-red-800 dark:text-red-300">That didn&apos;t send. Please try again later.</p>
        ) : null}
      </form>
    </details>
  );
}
