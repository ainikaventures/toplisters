/**
 * What a job advert itself says about visa sponsorship, with the sentence
 * that says it. This is the ONLY source for "sponsorship offered": an
 * employer's licence or the job's country never counts (see visa-pathways.ts).
 *
 * Works sentence by sentence:
 *   refused      "we are unable to provide visa sponsorship"
 *   rightToWork  "you must have the right to work in the UK"
 *   conditional  "we sponsor visas, but not for every role"
 *   offered      "we can sponsor visas"
 * A refusal always wins, then conditional, then offered. A sentence that
 * mentions visas without clearly saying one of these is left as unknown;
 * findUnclearVisaSentences() lists those so new phrasings can be added.
 *
 * Pure module: shared by the web app, the worker, scripts and tests.
 */

export type VisaSponsor = "offered" | "not_offered" | "unknown";
export type VisaClaim = "offered" | "conditional" | "refused" | "rightToWork" | "unknown";

const VISA = String.raw`(?:visas?|work permits?|skilled worker|tier 2|h-?1b|certificates? of sponsorship)`;
/** Someone or something an employer sponsors for immigration. */
const SPONSORED = String.raw`(?:visas?|work permits?|you\b|candidates?|applicants?|employees|people|international|overseas|skilled worker)`;

/** Is the sentence about sponsoring workers at all? */
const TOPIC = new RegExp(
  [
    String.raw`\b(?:visa|work permit|immigration|employment|skilled worker|tier 2|h-?1b)s?[\s/-]+sponsor`,
    String.raw`\bsponsor(?:s|ed|ing|ship)?\b.{0,50}\b${VISA}`,
    String.raw`\bsponsorship\b`,
    String.raw`\bsponsor\s+(?:\w+\s+){0,3}${SPONSORED}`,
    String.raw`\b(?:cannot|can'?t|unable to|not able to|won'?t|will not|do not|don'?t)\s+(?:\w+\s+)?sponsor\b`,
    String.raw`\bvisa (?:support|assistance|applications?)\b`,
    String.raw`\bcertificates? of sponsorship\b`,
    String.raw`\bno visas?\b`,
  ].join("|"),
  "i",
);
/** Sponsorship that has nothing to do with work visas. */
const OTHER_SPONSORSHIP =
  /\b(?:event|brand|sports?|executive|exec|corporate|commercial|bin|clinical|trial|project|programme|program|study|studies|partners?|partnerships?|marketing|conference|charit\w+|community|media|content|bank|qualifications?|certifications?|courses?|exams?|training|acca|cima|degree|tuition|green card holders)\b[^.]{0,30}\bsponsor|\bsponsor(?:s|ed|ing|ship)?\b[^.]{0,30}\b(?:events?|brands?|sports?|deals?|packages?|sales|revenue|activations?|opportunities|conferences?|charit\w+|programmes|programs|stud(?:y|ies)|qualifications?|certifications?|courses?|exams?|training|acca|cima|degree|tuition)\b/i;
/** Named traps that still mention a visa word or an offer verb. */
const NOT_WORK_VISA = /\bexport (?:laws?|licen[cs]e|control)|\bsponsor\w*\b[^.]{0,20}\bfor relocation\b/i;
const EXPLICIT_VISA = new RegExp(String.raw`\b(?:${VISA}|immigration)\b`, "i");
/** The job involves handling visas; it isn't an offer. */
const VISA_DUTIES =
  /\b(?:manag(?:e|es|ing)|administer\w*|process(?:es|ing)?|coordinat\w+|oversee\w*|responsib\w+|advis\w+|advice|expertise|experience (?:of|in|with)|knowledge|understanding|queries|compliance|liais\w+|handl\w+|clients?)\b/i;

const NEGATIVE = String.raw`(?:no|not|cannot|can'?t|won'?t|don'?t|doesn'?t|isn'?t|aren'?t|unable|without|unfortunately|never|neither|nor|ineligible)`;
const SPONSOR_WORD = String.raw`(?:sponsor(?:s|ed|ing|ship)?|visa (?:support|assistance|applications?))`;
const REFUSED = new RegExp(
  String.raw`\b${NEGATIVE}\b[^.]{0,90}\b${SPONSOR_WORD}\b|\b${SPONSOR_WORD}\b[^.]{0,60}\b(?:not|cannot|can'?t|won'?t|isn'?t|unavailable|unable)\b|\bno visas?\b|\bsponsorship\b[^.]{0,20}[:\-–]\s*no\b`,
  "i",
);
/** "If you don't have the right to work, we can sponsor you": not a refusal. */
const IF_NO_RIGHT =
  /\b(?:if|even if|for (?:those|candidates|anyone)|do(?:es)? (?:you )?not (?:already )?have|don'?t (?:already |currently )?have)\b[^.]{0,60}\b(?:right to work|visa|work permit)\b[^.]{0,40}\b(?:we|can|will|is available)\b/i;

const RIGHT = String.raw`(?:right to work|authori[sz](?:ation|ed) to work|work authori[sz]ation|eligib(?:le|ility) to work|entitled to work|legally (?:able|permitted) to work|permission to work)`;
const RIGHT_TO_WORK = new RegExp(
  String.raw`\b(?:must|need to|needs to|have to|required to|should)\b(?:(?!\b(?:provide|prove|show|evidence|proof|verify|complete)\b)[^.]){0,50}\b${RIGHT}\b|\b${RIGHT}\b[^.]{0,50}\b(?:is|are) (?:required|essential|mandatory|necessary)\b`,
  "i",
);

const CAN = String.raw`(?:can|will|do|able to|happy to|willing to|open to|may|might|could|also|we)`;
const OFFERED = new RegExp(
  [
    // "we can sponsor visas", "we do sponsor visas", "will sponsor candidates"
    String.raw`\b${CAN}\s+(?:also\s+|consider\s+|potentially\s+|gladly\s+)?sponsor(?:ing)?\s+(?:\w+\s+){0,4}${SPONSORED}`,
    // "visa sponsorship (is) available", "sponsorship & relocation available"
    String.raw`\bsponsorship\b(?:[^.]{0,40})\b(?:available|offered|provided|possible|considered|included)\b`,
    String.raw`\b(?:visa|skilled worker|tier 2)\s+(?:sponsorship|visa)\s*[:\-–]\s*(?:yes|available|offered)\b`,
    // "we offer / provide / are able to provide visa sponsorship"
    String.raw`\b(?:offer|offers|offering|provide|provides|providing|includes?|including|consider|eligible for)\s+(?:\w+[\s,/&]+){0,4}?(?:visa|immigration|work permit|skilled worker|tier 2|certificates? of|full|uk)?\s*sponsorship\b`,
    String.raw`\b(?:offer|offers|provide|provides)\s+(?:\w+\s+){0,3}visa (?:support|assistance)\b`,
    String.raw`\bcertificates? of sponsorship\b[^.]{0,30}\b(?:available|offered|provided|issued)\b`,
  ].join("|"),
  "i",
);
const CONDITIONAL =
  /\b(?:may|might|could|potentially|possible|possibly|considered|consider|some|certain|select(?:ed)?|limited|exceptional|case[- ]by[- ]case|depend(?:s|ing|ent)|subject to|where (?:possible|appropriate|eligible)|eligible|(?:not|n'?t)\b[^.]{0,60}\b(?:every|all|each|always|guarantee\w*))\b/i;

/** Sentences in reading order; bullets and line breaks end a sentence too. */
function sentences(text: string): string[] {
  return text
    .split(/\n+|(?<=[.!?])\s+|\s*[•▪●✅✨📍💰|]\s*|;\s+|\s\*\s/u)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

/** What one sentence says; null when it isn't about sponsoring workers. */
export function classifyVisaSentence(sentence: string): VisaClaim | null {
  const s = sentence.replace(/[’‘]/g, "'").replace(/\bs\s*ponsor/gi, (m) => m.replace(/\s/g, ""));
  if (NOT_WORK_VISA.test(s)) return null;
  const topic = TOPIC.test(s) && (EXPLICIT_VISA.test(s) || !OTHER_SPONSORSHIP.test(s));
  if (!topic) return RIGHT_TO_WORK.test(s) && !s.endsWith("?") ? "rightToWork" : null;
  if (s.endsWith("?")) return "unknown";

  const offered = OFFERED.test(s) && !VISA_DUTIES.test(s);
  // "aren't able to sponsor visas for every role" limits an offer.
  if (/(?:not|n't)\b[^.]{0,80}\b(?:every|all|each|always|guarantee\w*)\b/i.test(s)) return "conditional";
  // "We can sponsor visas for the UK (not Spain)".
  if (offered && /\(not\b/i.test(s)) return "conditional";
  if (REFUSED.test(s) && !IF_NO_RIGHT.test(s)) return "refused";
  if (offered) return CONDITIONAL.test(s) ? "conditional" : "offered";
  if (RIGHT_TO_WORK.test(s)) return "rightToWork";
  return "unknown";
}

export interface VisaDetail {
  claim: VisaClaim;
  /** true = offered, false = not_offered, null = unknown or conditional. */
  value: boolean | null;
  label: VisaSponsor;
  /** Sentences from the advert that support the claim, strongest first. */
  evidence: string[];
}

const MAX_EVIDENCE = 400;

export function detectVisaSponsorshipDetail(text: string | null | undefined): VisaDetail {
  const found: Record<VisaClaim, string[]> = {
    offered: [], conditional: [], refused: [], rightToWork: [], unknown: [],
  };
  for (const s of text ? sentences(text) : []) {
    const claim = classifyVisaSentence(s);
    if (claim && !found[claim].includes(s)) found[claim].push(s);
  }
  const claim: VisaClaim = found.refused.length
    ? "refused"
    : found.rightToWork.length
      ? "rightToWork"
      : found.conditional.length
        ? "conditional"
        : found.offered.length
          ? "offered"
          : "unknown";
  const value = claim === "offered" ? true : claim === "refused" || claim === "rightToWork" ? false : null;
  return {
    claim,
    value,
    label: visaSponsorLabel(value),
    evidence:
      claim === "unknown"
        ? []
        : (claim === "conditional" ? [...found.conditional, ...found.offered] : found[claim])
            .slice(0, 3)
            .map((s) => s.slice(0, MAX_EVIDENCE)),
  };
}

export function visaSponsorLabel(value: boolean | null | undefined): VisaSponsor {
  return value === true ? "offered" : value === false ? "not_offered" : "unknown";
}

/** Columns stored for one job. Written by the pipeline and the backfill. */
export function visaColumns(text: string | null | undefined): {
  visaSponsorship: boolean | null;
  visaConditional: boolean;
  visaEvidence: string | null;
} {
  const d = detectVisaSponsorshipDetail(text);
  return {
    visaSponsorship: d.value,
    visaConditional: d.claim === "conditional",
    visaEvidence: d.evidence[0] ?? null,
  };
}

/** Sentences about visas or sponsorship that the rules can't read yet. */
export function findUnclearVisaSentences(text: string | null | undefined): string[] {
  if (!text || detectVisaSponsorshipDetail(text).claim !== "unknown") return [];
  return sentences(text).filter(
    (s) =>
      classifyVisaSentence(s) === "unknown" ||
      (/\b(?:visas?|(?:job|work|employment|we|will|can) sponsor(?:ship)?|right to work)\b/i.test(s) &&
        !OTHER_SPONSORSHIP.test(s) &&
        classifyVisaSentence(s) === null),
  );
}

// ── Roles where sponsorship is unusual ────────────────────────────────────

const CLEARANCE =
  /\b(?:security[- ]cleared|(?:sc|dv|bpss|nppv\d?|ctc|edv)[- ](?:cleared|clearance)|(?:security|secret|government) clearance)\b/i;
const NO_CLEARANCE = /\b(?:no|not|without)\b[^.]{0,30}\bclearance\b/i;
const CONTRACT =
  /\b(?:(?:inside|outside) ir35|\d+[- ]?(?:month|week)s? contract|contract (?:role|position|length|duration))\b/i;
const CONTRACT_TITLE = /\b(?:contractor|contract)\b(?!s?\s*(?:manag|admin|law|specialist|lead|officer|support|director|analyst|negotiat|surveyor|catering|clean))/i;

export type RestrictedRole = "clearance" | "contract";

/** Security-cleared and contract roles never get an employer-licence label
 *  unless the advert itself offers sponsorship. */
export function restrictedRole(j: {
  title: string;
  descriptionText: string;
  jobType: string;
  salaryPeriod?: string | null;
}): RestrictedRole | null {
  const text = `${j.title}. ${j.descriptionText}`;
  if (CLEARANCE.test(text) && !NO_CLEARANCE.test(text)) return "clearance";
  if (
    j.jobType === "contract" ||
    j.salaryPeriod === "daily" ||
    CONTRACT_TITLE.test(j.title) ||
    CONTRACT.test(text)
  ) {
    return "contract";
  }
  return null;
}
