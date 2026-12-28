"use client";

import Link from "next/link";

/** Shown when a page fails. The reference matches `digest` in the server log. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-4 bg-background px-6 text-foreground">
      <h1 className="text-2xl font-semibold tracking-tight">This page didn&apos;t load</h1>
      <p className="text-sm text-foreground/80">Something went wrong on our side. Try again in a moment.</p>
      <div className="flex gap-4 text-sm">
        <button type="button" onClick={reset} className="rounded-md bg-foreground px-4 py-2 font-medium text-background">
          Try again
        </button>
        <Link href="/jobs" className="self-center underline underline-offset-2">
          All jobs
        </Link>
      </div>
      {error.digest ? <p className="text-xs text-foreground/70">Reference: {error.digest}</p> : null}
    </main>
  );
}
