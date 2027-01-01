import Link from "next/link";
import type { ListedJob } from "@/lib/jobs/repeats";
import { InitialsAvatar } from "@/app/jobs/_components/InitialsAvatar";
import {
  salaryLabel,
  workModeLabel,
  jobTypeLabel,
  relativeTime,
  excerpt,
} from "@/lib/format";
import { slugify } from "@/lib/slug";
import { CityLink } from "./CityLink";
import { LocationBadge } from "./LocationBadge";
import { VisaLabels } from "./VisaLabels";

/**
 * Text-rich, always-visible job row — the standard listing card across the
 * home page, /jobs, country/city pages and "Similar roles".
 *
 * It surfaces the title, company, location, work mode, type, salary and
 * posted date as crawlable text (better for SEO and scanning) rather than the
 * old logo-first hover-reveal card. Rendered as a semantic <article> with a
 * single <h3> title link and a <time> for the posting date.
 */
export function JobListItem({ job }: { job: ListedJob }) {
  const href = `/job/${job.id}/${slugify(job.title)}`;
  const salary = salaryLabel(job);
  const workMode = workModeLabel(job.workMode);
  const jobType = jobTypeLabel(job.jobType);
  const summary = excerpt(job.descriptionText, 60);
  const postedIso = new Date(job.postedDate).toISOString();

  const tags = [workMode, jobType, salary].filter(Boolean) as string[];

  return (
    <article className="group relative flex min-w-0 gap-4 rounded-xl border border-foreground/10 bg-background p-4 transition-colors hover:border-foreground/30">
      <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-foreground/10 bg-muted">
        {job.companyLogoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={job.companyLogoUrl}
            alt={`${job.companyName} logo`}
            loading="lazy"
            className="max-h-10 max-w-10 object-contain"
          />
        ) : (
          <InitialsAvatar name={job.companyName} className="size-full" />
        )}
      </div>

      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-semibold leading-snug">
          {/* Stretched link makes the whole card clickable while keeping the
              title as the accessible link text. */}
          <Link
            href={href}
            className="after:absolute after:inset-0 hover:underline focus-visible:underline focus-visible:outline-none"
          >
            {job.title}
          </Link>
        </h3>

        {/* A long company name is shortened before the city is. */}
        <p className="mt-0.5 flex min-w-0 text-sm text-foreground/70">
          <span className="truncate font-medium text-foreground/80">{job.companyName}</span>
          {job.city ? (
            <>
              <span className="mx-1.5 text-foreground/30">·</span>
              {/* Above the card's own link, so the city can be clicked. */}
              <CityLink city={job.city} countryCode={job.countryCode} className="relative z-10 max-w-[60%] shrink-0 truncate" />
            </>
          ) : null}
        </p>

        {summary ? (
          <p className="mt-2 line-clamp-3 break-words text-sm leading-relaxed text-foreground/60">
            {summary}
          </p>
        ) : null}

        <ul className="mt-2 flex flex-wrap items-center gap-1.5">
          {job.isActive ? null : (
            <li className="rounded-full border border-foreground/40 px-2 py-0.5 text-xs font-medium text-foreground">Closed</li>
          )}
          <li>
            <LocationBadge countryCode={job.countryCode} locationText={job.locationText} />
          </li>
          {(job.locationCount ?? 0) > 1 ? (
            <li className="rounded-full border border-foreground/15 bg-muted px-2 py-0.5 text-xs font-medium text-foreground/80">
              {job.locationCount} locations
            </li>
          ) : null}
          {tags.map((t) => (
            <li
              key={t}
              className="rounded-full border border-foreground/10 bg-muted px-2 py-0.5 text-xs text-foreground/70"
            >
              {t}
            </li>
          ))}
          <VisaLabels job={job} />
        </ul>
      </div>

      <time
        dateTime={postedIso}
        className="shrink-0 self-start text-xs text-foreground/50"
      >
        {job.postedDateKnown ? null : "Added "}
        {relativeTime(job.postedDate)}
      </time>

      {job.isFeatured ? (
        <span className="absolute right-2 top-2 rounded-full bg-foreground px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-background">
          Featured
        </span>
      ) : null}
    </article>
  );
}
