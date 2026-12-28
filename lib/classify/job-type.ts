import type { $Enums } from "@/lib/generated/prisma/client";

type Stated = Exclude<$Enums.JobType, "unknown">;

const KINDS: [Stated, string][] = [
  ["full_time", "full[- ]?time"],
  ["part_time", "part[- ]?time"],
  ["internship", "internship"],
  ["contract", "fixed[- ]term|contract"],
  ["temp", "temporary"],
];
const LABEL = "(?:job|contract|employment|position|working|work)\\s?(?:type|hours|pattern|time)|hours|contract|schedule";
const NOUN = "role|position|job|opportunity|vacancy|basis|employment|post";

/**
 * Job type stated in the title ("Cleaner - Part Time"), in a label ("Contract
 * type: Permanent, full-time") or as "a full-time role". Null when the advert
 * doesn't say, or says more than one thing.
 */
export function statedJobType(title: string, text: string): Stated | null {
  const inTitle = KINDS.filter(([, re]) => new RegExp(`\\b(?:${re})\\b(?!\\s+(?:manager|administrator|lawyer|specialist))`, "i").test(title));
  if (inTitle.length === 1) {
    // "Contract Engineer" is; "Contracts Manager" isn't, and \b already excludes it.
    return inTitle[0][0];
  }
  if (inTitle.length > 1) return null;

  const found = new Set<Stated>();
  // Contract and temporary are too common in other senses to trust in prose.
  for (const [kind, re] of KINDS.slice(0, 2)) {
    const labelled = new RegExp(`\\b(?:${LABEL})\\s*[:–-]\\s*(?:permanent\\W{1,3})?(?:${re})\\b`, "i");
    const phrase = new RegExp(
      `\\b(?:this is|as|offering|seeking|on|for)\\s+(?:an?\\s+)?(?:(?:permanent|exciting|new)\\W{1,3}){0,2}(?:${re})\\W{1,3}(?:permanent\\s+)?(?:${NOUN})\\b`,
      "i",
    );
    if (labelled.test(text) || phrase.test(text)) found.add(kind);
  }
  return found.size === 1 ? [...found][0] : null;
}
