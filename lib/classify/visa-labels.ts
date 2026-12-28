import type { Job } from "@/lib/generated/prisma/client";
import { restrictedRole, type VisaClaim } from "./visa";
import { computeVisaPathways, type VisaPathway } from "./visa-pathways";

/** Card and page wording for what the advert says. */
export const CLAIM_LABEL: Record<Exclude<VisaClaim, "unknown">, string> = {
  offered: "Visa sponsorship offered",
  conditional: "Visa sponsorship for some roles",
  refused: "No visa sponsorship",
  rightToWork: "Right to work required",
};

/** Claim from the stored columns, for lists that don't load the advert.
 *  "Offered" needs the advert's own sentence, as in the site's filter. */
export function storedOfferLabel(
  job: Pick<Job, "visaSponsorship" | "visaConditional" | "visaEvidence">,
): string | null {
  if (job.visaSponsorship && job.visaEvidence) return CLAIM_LABEL.offered;
  return job.visaConditional ? CLAIM_LABEL.conditional : null;
}

/** Said about UK roles where sponsorship is unusual and the advert is silent. */
export function restrictedLabel(job: Job, claim: VisaClaim): string | null {
  if (job.countryCode !== "GB" || claim !== "unknown") return null;
  const role = restrictedRole(job);
  if (role === "clearance") return "Security clearance: sponsorship not mentioned";
  if (role === "contract") return "Contract role: sponsorship not mentioned";
  return null;
}

/** The employer's name is an exact match on the UK sponsor register, and
 *  nothing in the advert makes saying so misleading. */
export function showLicence(job: Job, claim: VisaClaim): boolean {
  return (
    job.countryCode === "GB" &&
    job.employerLicensedSponsor === true &&
    job.sponsorMatchConfidence === "high" &&
    claim !== "refused" &&
    claim !== "rightToWork" &&
    restrictedLabel(job, claim) == null
  );
}

/**
 * Country badge: general information about visa routes in the job's country.
 * Dropped when it would contradict the advert (a sponsor-only route on a job
 * that refuses sponsorship) or when the pay is below the route's floor.
 */
export function countryBadge(job: Job, claim: VisaClaim): VisaPathway | null {
  const noSponsor =
    claim === "refused" || claim === "rightToWork" || restrictedLabel(job, claim) != null;
  const usable = computeVisaPathways(job).pathways.filter(
    (p) => p.threshold_met !== false && !(noSponsor && p.needs_sponsor),
  );
  return usable.find((p) => p.freedom === "high") ?? usable[0] ?? null;
}
