import { normalizedSalaryUsd } from "@/lib/format";

/**
 * Freedom-oriented visa-pathway tagging (Task 9).
 *
 * Most work-visa schemes are COUNTRY-level: if a role is in country X, scheme Y
 * is in principle available. So this is mostly a per-country map plus, where the
 * scheme has one, a salary-threshold check (compared via the Task-7 USD
 * normalisation so it works regardless of the posting's currency) and, for the
 * UK, an employer-licence gate from the Register of Licensed Sponsors (Task 8).
 *
 * "freedom" ranks how untethered the route is from a single employer:
 *   high   — PR / self-sponsored / quickly-portable (Express Entry, 189,
 *            Green Visa, Scale-up). These drive `flexible_visa`.
 *   medium — sponsor-tied but a real settlement pathway (Skilled Worker,
 *            Critical Skills, Blue Card, Opportunity Card).
 *
 * CAVEAT: occupation-eligibility gates (Ireland CSEP list, Australia 189 skilled
 * list, German shortage occupations) are NOT applied — we don't classify
 * occupations yet — so those schemes are tagged country-wide. Country + salary
 * is the reliable part; treat the tag as "scheme available", not "you qualify".
 */

export type VisaFreedom = "high" | "medium";

interface SchemeDef {
  name: string;
  country: string;
  freedom: VisaFreedom;
  /** Short human blurb for the UI badge. */
  blurb: string;
  /** Annual salary floor in the scheme's native currency, if any. */
  threshold?: { amount: number; currency: string };
  /** The route needs an employer to sponsor it. */
  needsSponsor?: boolean;
  /** Employer-licence gate sourced from Task 8. */
  requires?: "licensed_sponsor" | "scaleup_sponsor";
}

const COUNTRY_SCHEMES: Record<string, SchemeDef[]> = {
  GB: [
    {
      name: "Scale-up Worker",
      country: "United Kingdom",
      freedom: "high",
      blurb: "6mo tied, then free",
      needsSponsor: true,
      requires: "scaleup_sponsor",
    },
    {
      name: "Skilled Worker",
      country: "United Kingdom",
      freedom: "medium",
      blurb: "licensed employer",
      // gov.uk/skilled-worker-visa/your-job, checked 28 December 2026.
      threshold: { amount: 41700, currency: "GBP" },
      needsSponsor: true,
      requires: "licensed_sponsor",
    },
  ],
  IE: [
    {
      name: "Critical Skills Employment Permit",
      country: "Ireland",
      freedom: "medium",
      needsSponsor: true,
      blurb: "9mo tied, then free; Stamp 4 @21mo",
      threshold: { amount: 38000, currency: "EUR" },
    },
  ],
  CA: [
    {
      name: "Express Entry (FSW)",
      country: "Canada",
      freedom: "high",
      blurb: "PR day one, no employer",
    },
  ],
  AU: [
    {
      name: "Skilled Independent 189",
      country: "Australia",
      freedom: "high",
      blurb: "PR, no sponsor",
    },
  ],
  AE: [
    {
      name: "Green Visa (self-sponsored)",
      country: "United Arab Emirates",
      freedom: "high",
      blurb: "self-sponsored, no tie",
      threshold: { amount: 360000, currency: "AED" }, // ~AED 30k/mo
    },
    {
      name: "Golden Visa",
      country: "United Arab Emirates",
      freedom: "high",
      blurb: "10-yr, self-sponsored, family",
      threshold: { amount: 360000, currency: "AED" }, // skilled-professional route, ~AED 30k/mo
    },
  ],
  DE: [
    {
      name: "EU Blue Card",
      country: "Germany",
      freedom: "medium",
      needsSponsor: true,
      blurb: "tied; settle 21–33mo",
      threshold: { amount: 48300, currency: "EUR" },
    },
    {
      name: "Opportunity Card",
      country: "Germany",
      freedom: "medium",
      blurb: "enter to job-hunt",
    },
  ],
  NL: [
    {
      name: "Highly Skilled Migrant",
      country: "Netherlands",
      freedom: "medium",
      needsSponsor: true,
      blurb: "sponsor-tied, fast settlement",
      threshold: { amount: 66000, currency: "EUR" }, // ~30+ salary criterion
    },
  ],
  SG: [
    {
      name: "Employment Pass",
      country: "Singapore",
      freedom: "medium",
      needsSponsor: true,
      blurb: "tied to employer",
      threshold: { amount: 67200, currency: "SGD" }, // ~S$5,600/mo general floor
    },
    {
      name: "Tech.Pass",
      country: "Singapore",
      freedom: "high",
      blurb: "self-sponsored, 2-yr",
      threshold: { amount: 240000, currency: "SGD" }, // ~S$20k/mo route
    },
  ],
  NZ: [
    {
      name: "Skilled Migrant (Residence)",
      country: "New Zealand",
      freedom: "high",
      blurb: "PR, points-based, no single employer",
      threshold: { amount: 66000, currency: "NZD" },
    },
  ],
};

export interface VisaPathway {
  name: string;
  country: string;
  freedom: VisaFreedom;
  blurb: string;
  threshold_met: boolean | null;
  needs_sponsor: boolean;
}

export interface VisaPathwaysResult {
  pathways: VisaPathway[];
  flexible_visa: boolean;
  schemes: string[];
}

export interface PathwayJobInput {
  countryCode: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  salaryPeriod: string | null;
  employerLicensedSponsor?: boolean | null;
  sponsorRoutes?: string[];
  sponsorMatchConfidence?: string | null;
}

const SCALEUP_ROUTE_RE = /scale[\s-]?up/i;

function thresholdUsd(t: { amount: number; currency: string }): number | null {
  return (
    normalizedSalaryUsd({
      salaryMin: t.amount,
      salaryMax: null,
      salaryCurrency: t.currency,
      salaryPeriod: "yearly",
    })?.min ?? null
  );
}

function jobUsd(j: PathwayJobInput): number | null {
  const n = normalizedSalaryUsd(j);
  if (!n) return null;
  return n.max ?? n.min;
}

export function computeVisaPathways(j: PathwayJobInput): VisaPathwaysResult {
  const schemes = j.countryCode ? COUNTRY_SCHEMES[j.countryCode.toUpperCase()] ?? [] : [];
  const pathways: VisaPathway[] = [];
  let flexible = false;
  // Only an exact name match on the register counts as a licensed employer.
  const strongMatch = j.employerLicensedSponsor === true && j.sponsorMatchConfidence === "high";

  for (const s of schemes) {
    if (s.requires && !strongMatch) continue;
    if (
      s.requires === "scaleup_sponsor" &&
      !(j.sponsorRoutes ?? []).some((r) => SCALEUP_ROUTE_RE.test(r))
    ) {
      continue;
    }

    let thresholdMet: boolean | null = null;
    if (s.threshold) {
      const tu = thresholdUsd(s.threshold);
      const ju = jobUsd(j);
      thresholdMet = tu != null && ju != null ? ju >= tu : null;
    }

    pathways.push({
      name: s.name,
      country: s.country,
      freedom: s.freedom,
      blurb: s.blurb,
      threshold_met: thresholdMet,
      needs_sponsor: s.needsSponsor === true,
    });
    // Unknown pay is not evidence that a salary floor is met.
    if (s.freedom === "high" && (!s.threshold || thresholdMet === true)) flexible = true;
  }

  return { pathways, flexible_visa: flexible, schemes: pathways.map((p) => p.name) };
}
