import type { Job } from "@/lib/generated/prisma/client";
import { detectVisaSponsorshipDetail } from "@/lib/classify/visa";
import { CLAIM_LABEL, countryBadge, restrictedLabel } from "@/lib/classify/visa-labels";
import type { VisaPathway } from "@/lib/classify/visa-pathways";

const SHORT: Record<string, string> = {
  "Scale-up Worker": "Scale-up",
  "Critical Skills Employment Permit": "Critical Skills",
  "Express Entry (FSW)": "Express Entry",
  "Green Visa (self-sponsored)": "Green Visa",
  "EU Blue Card": "Blue Card",
};

const PILL = "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium";

function flagEmoji(cc: string | null): string {
  if (!cc || cc.length !== 2) return "";
  return cc
    .toUpperCase()
    .replace(/[A-Z]/g, (c) => String.fromCodePoint(0x1f1e6 + c.charCodeAt(0) - 65));
}

/** Visa route that exists in the country. Not a claim about the job. */
export function CountryBadge({ pathway, countryCode }: { pathway: VisaPathway; countryCode: string }) {
  const high = pathway.freedom === "high";
  return (
    <span
      title={`${pathway.name} — ${pathway.blurb}. General visa information, not a promise about this job.`}
      className={`${PILL} ${
        high
          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
          : "border-foreground/15 bg-muted text-foreground/70"
      }`}
    >
      <span aria-hidden>{flagEmoji(countryCode)}</span>
      {high ? <span aria-hidden>⭐</span> : null}
      <span>
        {SHORT[pathway.name] ?? pathway.name} — {pathway.blurb}
      </span>
    </span>
  );
}

/** Visa labels on a job card, as <li> items. */
export function VisaLabels({ job }: { job: Job }) {
  const { claim } = detectVisaSponsorshipDetail(job.descriptionText);
  const restricted = restrictedLabel(job, claim);
  const badge = countryBadge(job, claim);
  return (
    <>
      {claim === "offered" ? (
        <li className={`${PILL} border-emerald-700 bg-emerald-700 text-white`}>
          <span aria-hidden>✓</span> {CLAIM_LABEL.offered}
        </li>
      ) : claim === "conditional" ? (
        <li className={`${PILL} border-amber-600/50 bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-100`}>
          {CLAIM_LABEL.conditional}
        </li>
      ) : null}
      {restricted ? (
        <li className={`${PILL} border-foreground/15 bg-muted text-foreground/70`}>{restricted}</li>
      ) : null}
      {badge ? (
        <li className="relative z-10">
          <CountryBadge pathway={badge} countryCode={job.countryCode} />
        </li>
      ) : null}
    </>
  );
}
