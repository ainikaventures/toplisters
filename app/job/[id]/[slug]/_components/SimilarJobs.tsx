import type { ListedJob } from "@/lib/jobs/repeats";
import Link from "next/link";
import { JobListItem } from "@/app/_components/JobListItem";

export function SimilarJobs({ jobs, href }: { jobs: ListedJob[]; href: string }) {
  if (jobs.length === 0) return null;
  return (
    <section className="mt-16 border-t border-foreground/10 pt-10">
      <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-semibold tracking-tight">Similar jobs</h2>
        <Link href={href} className="text-sm underline underline-offset-2">
          See all similar jobs
        </Link>
      </div>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {jobs.map((job) => (
          <li key={job.id} className="min-w-0">
            <JobListItem job={job} />
          </li>
        ))}
      </ul>
    </section>
  );
}
