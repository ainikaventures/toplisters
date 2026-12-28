import type { VisaDetail } from "./visa";

const ENTITIES: Record<string, string> = {
  "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": " ",
};

/**
 * Wrap the evidence sentences in <mark> inside already-sanitised description
 * HTML. Matches on visible characters only, so a sentence split by tags
 * ("We can <b>sponsor</b> visas") is still found; each text run gets its own
 * <mark>, which keeps the markup valid. Only fixed tags are inserted, never
 * advert text, so the output is as safe as the input.
 */
export function highlightEvidence(html: string, visa: VisaDetail): string {
  if (visa.evidence.length === 0) return html;
  const kind = visa.claim === "rightToWork" ? "refused" : visa.claim;

  // Visible, non-space characters with their position in the HTML.
  let visible = "";
  const at: { start: number; end: number }[] = [];
  const token = /<[^>]*>|&(?:amp|lt|gt|quot|nbsp|#39);|[\s\S]/g;
  for (const m of html.matchAll(token)) {
    const t = m[0];
    if (t.length > 1 && t[0] === "<") continue;
    const ch = ENTITIES[t] ?? t;
    if (/\s/.test(ch)) continue;
    visible += ch.toLowerCase().slice(0, 1);
    at.push({ start: m.index!, end: m.index! + t.length });
  }

  const marked = new Array<boolean>(at.length).fill(false);
  for (const sentence of visa.evidence) {
    const needle = [...sentence.replace(/\s+/g, "")].map((c) => c.toLowerCase().slice(0, 1)).join("");
    if (!needle) continue;
    const i = visible.indexOf(needle);
    if (i >= 0) marked.fill(true, i, i + needle.length);
  }

  let out = "";
  let pos = 0;
  for (let i = 0; i < at.length; ) {
    if (!marked[i]) {
      i++;
      continue;
    }
    // Extend while marked and only whitespace (no tag) lies between characters.
    let j = i;
    while (j + 1 < at.length && marked[j + 1] && !html.slice(at[j].end, at[j + 1].start).includes("<")) j++;
    out += `${html.slice(pos, at[i].start)}<mark data-visa="${kind}">${html.slice(at[i].start, at[j].end)}</mark>`;
    pos = at[j].end;
    i = j + 1;
  }
  return out + html.slice(pos);
}
