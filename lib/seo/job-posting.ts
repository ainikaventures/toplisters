import type { Job } from "@/lib/generated/prisma/client";
import { countryName } from "@/lib/format";
import { OWN_SOURCES } from "@/lib/jobs/replaced-rules";
import { hasKnownSalary } from "@/lib/salary";
import { slugify } from "@/lib/slug";

const EMPLOYMENT_TYPE: Partial<Record<Job["jobType"], string>> = {
  full_time: "FULL_TIME",
  part_time: "PART_TIME",
  contract: "CONTRACTOR",
  temp: "TEMPORARY",
  internship: "INTERN",
};

const SALARY_UNIT: Record<string, string> = {
  hourly: "HOUR",
  daily: "DAY",
  weekly: "WEEK",
  monthly: "MONTH",
  yearly: "YEAR",
};

const MIN_WORDS = 30;

/** Some feeds send only the start of an advert, ending in "…". */
export function isCompleteDescription(text: string): boolean {
  const t = text.trim();
  return !/(…|\.\.\.)$/.test(t) && t.split(/\s+/).length >= MIN_WORDS;
}

/**
 * schema.org JobPosting for Google for Jobs, or null. Only jobs that come from
 * the employer: aggregator copies are cut short, and some providers' terms
 * forbid sending them to Google. Google's rules also leave out expired jobs,
 * incomplete descriptions, and jobs without a known country or posting date.
 * https://developers.google.com/search/docs/appearance/structured-data/job-posting
 *
 * Everything here must also be visible on the job page, so leave out anything
 * the page doesn't show, and never fill in a value we don't know.
 */
export function jobPosting(job: Job, siteUrl: string, now = new Date()): Record<string, unknown> | null {
  if (!OWN_SOURCES.includes(job.source) && !job.isUserSubmitted) return null;
  if (!job.postedDateKnown) return null;
  if (!job.isActive || (job.closingDate && job.closingDate < now)) return null;
  if (!isCompleteDescription(job.descriptionText)) return null;
  if (!job.countryCode || job.countryCode === "ZZ") return null;

  const employmentType = EMPLOYMENT_TYPE[job.jobType];
  return {
    "@context": "https://schema.org/",
    "@type": "JobPosting",
    title: job.title,
    description: job.descriptionHtml || job.descriptionText,
    datePosted: job.postedDate.toISOString(),
    hiringOrganization: { "@type": "Organization", name: job.companyName },
    // "Direct" means one apply click at most. We send people to another site to
    // apply again, except when the advert gives an email address.
    directApply: job.applyUrl.startsWith("mailto:"),
    url: `${siteUrl}/job/${job.id}/${slugify(job.title)}`,
    ...(job.closingDate ? { validThrough: job.closingDate.toISOString() } : {}),
    ...(employmentType ? { employmentType } : {}),
    ...(job.skills.length > 0 ? { skills: job.skills.join(", ") } : {}),
    ...(job.workMode === "remote"
      ? {
          jobLocationType: "TELECOMMUTE",
          applicantLocationRequirements: { "@type": "Country", name: countryName(job.countryCode) },
        }
      : {
          jobLocation: {
            "@type": "Place",
            address: {
              "@type": "PostalAddress",
              ...(job.city ? { addressLocality: job.city } : {}),
              addressCountry: job.countryCode,
            },
          },
        }),
    ...(hasKnownSalary(job) && job.salaryCurrency
      ? {
          baseSalary: {
            "@type": "MonetaryAmount",
            currency: job.salaryCurrency,
            value: {
              "@type": "QuantitativeValue",
              ...(job.salaryMin && job.salaryMin === job.salaryMax
                ? { value: job.salaryMin }
                : {
                    ...(job.salaryMin ? { minValue: job.salaryMin } : {}),
                    ...(job.salaryMax ? { maxValue: job.salaryMax } : {}),
                  }),
              unitText: SALARY_UNIT[job.salaryPeriod!],
            },
          },
        }
      : {}),
  };
}
