import type { Job } from "@/lib/generated/prisma/client";
import { jobPosting } from "@/lib/seo/job-posting";
import { jsonLd } from "@/lib/seo/json-ld";

/** Google for Jobs markup, when the job qualifies (lib/seo/job-posting.ts). */
export function JobJsonLd({ job, siteUrl }: { job: Job; siteUrl: string }) {
  const json = jobPosting(job, siteUrl);
  if (!json) return null;
  return (
    <script
      type="application/ld+json"
      // eslint-disable-next-line react/no-danger
      dangerouslySetInnerHTML={{ __html: jsonLd(json) }}
    />
  );
}
