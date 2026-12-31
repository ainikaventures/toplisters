/**
 * Reads a job from an ordinary web page: one without machine-readable details,
 * but which labels them for people ("Location: Leeds", "Closing date: 3 Jan").
 * Anything not labelled or stated is left out, and a page without enough of it
 * is not taken as a job. No database here.
 */
import { cleanHtml, htmlToPlainText } from "@/lib/sources/utils";
import type { Page } from "./website";

interface Pay {
  minValue: number | null;
  maxValue: number | null;
  unitText: string;
}

export interface PageJob {
  title: string;
  /** As written; ukLocation() decides whether we know where it is. */
  location: string;
  description: string;
  employmentType: string;
  pay: Pay | null;
  posted: string | null;
  closes: string | null;
}

type Label = "location" | "salary" | "closes" | "posted" | "hours" | "contract" | "reference";
const LABELS: [Label, RegExp][] = [
  ["location", /^(?:job |work |office )?locations?$|^place of work$|^workplace$|^based (?:at|in)$/i],
  ["salary", /^(?:annual |starting )?(?:salary|pay|rate of pay)(?: range)?$/i],
  ["closes", /^(?:application )?(?:closing date|deadline|expiry date|closes|closes on|apply by)$/i],
  ["posted", /^(?:date posted|posted|posted on|date advertised|publish(?:ed)? date)$/i],
  ["hours", /^(?:working |contract(?:ed)? |weekly )?(?:hours|working pattern)(?: per week)?$/i],
  ["contract", /^(?:contract|contract type|job type|employment type|employment|vacancy type|type of contract)$/i],
  ["reference", /^(?:job |vacancy )?(?:ref|reference|id)(?: number| no\.?| code)?$/i],
];

const NOT_A_TITLE = /^(?:(?:current |our |all |latest )?(?:jobs?|careers?|vacanc(?:y|ies)|opportunities|openings)\b|(?:join|work(?:ing)?) (?:us|for|with|at|our)|search|apply|welcome|page not found|job (?:details?|description|search)|about|why |life at|recruitment)/i;
const END = /^(?:similar|related|other|latest|more|recent) (?:jobs|vacancies|roles|opportunities|positions)\b|^share (?:this|on|via)\b|^(?:apply (?:now|online|for this)|your details|upload your cv)\b.*$|^back to\b|^(?:learn|read|find out) more$/i;

const lineBreaks = (html: string) => html.replace(/<\/?(?:p|div|li|ul|ol|tr|td|th|dt|dd|dl|h[1-6]|br|span|strong|b|section|article|label)\b[^>]*>/gi, (t) => `\n${t}`);

function textLines(html: string): string[] {
  return lineBreaks(html)
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;|&#160;/g, " ")
    .split("\n")
    .map((l) => htmlToPlainText(l).replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** A date with a year, written the British way. "3 days ago" is not a date. */
export function ukDate(text: string): string | null {
  const t = text.replace(/(\d)\s*(?:st|nd|rd|th)\b/gi, "$1");
  const numeric = t.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](20\d{2}|\d{2})\b/);
  const named = t.match(/\b(\d{1,2})\s+(?:of\s+)?([A-Za-z]{3,9}),?\s+(20\d{2})\b/);
  const us = t.match(/\b([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(20\d{2})\b/);
  const iso = t.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  const month = (m: string) => MONTHS.indexOf(m.slice(0, 3).toLowerCase()) + 1;
  const [y, m, d] = iso
    ? [+iso[1], +iso[2], +iso[3]]
    : named && month(named[2])
      ? [+named[3], month(named[2]), +named[1]]
      : us && month(us[1])
        ? [+us[3], month(us[1]), +us[2]]
        : numeric
          ? [+numeric[3] % 100 + 2000, +numeric[2], +numeric[1]]
          : [0, 0, 0];
  const date = new Date(Date.UTC(y, m - 1, d));
  return y > 2015 && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date.toISOString().slice(0, 10) : null;
}

/** Pay from its label, only when the amount and what it is for are both plain. */
export function labelledPay(text: string): Pay | null {
  const unit = text.match(/(?:per|an?|\/|p\.?)\s*(hour|day|week|month|year|annum)\b|\b(p\.?a\.?|annually|hourly|daily|weekly|monthly)(?=\W|$)/i);
  const unitText = { hour: "hour", hourly: "hour", day: "day", daily: "day", week: "week", weekly: "week", month: "month", monthly: "month" }[(unit?.[1] ?? unit?.[2] ?? "").toLowerCase()] ?? "year";
  // Part-time adverts often give the full-time figure as well.
  if (!unit || /\b(?:fte|pro[- ]?rata|equivalent|ote)\b/i.test(text)) return null;
  const amounts = [...text.matchAll(/£\s*(\d[\d,]*(?:\.\d+)?)\s*(k\b)?/gi)].map((m) => Number(m[1].replace(/,/g, "")) * (m[2] ? 1000 : 1));
  const [low, high] = amounts;
  if (amounts.length === 2 && low < high && /£\s*[\d,.]+k?\s*(?:-|–|—|to)\s*£/i.test(text)) return { minValue: low, maxValue: high, unitText };
  if (amounts.length !== 1 || !(low > 0) || /£\s*[\d,.]+k?\s*(?:-|–|—|to)\s*\d/i.test(text)) return null;
  if (/\bup to\b/i.test(text)) return { minValue: null, maxValue: low, unitText };
  return { minValue: low, maxValue: /\bfrom\b|\bstarting\b|\+/i.test(text) ? null : low, unitText };
}

/** Only what is stated: a contract being permanent says nothing about hours. */
function employmentOf(labelled: string, title: string, description: string): string | null {
  for (const text of [labelled, title, description]) {
    if (/\bintern(?:ship)?\b/i.test(title)) return "internship";
    const part = /\bpart[- ]?time\b/i.test(text);
    const full = /\bfull[- ]?time\b/i.test(text);
    if (part !== full) return part ? "part_time" : "full_time";
    const hours = text.match(/\b(\d{1,2}(?:\.\d+)?)\s*(?:contracted )?(?:hours|hrs)\s*(?:per|a|\/)\s*(?:week|wk)/i);
    if (hours && !part) return +hours[1] >= 35 && +hours[1] <= 48 ? "full_time" : +hours[1] < 30 ? "part_time" : null;
  }
  return null;
}

export function readLabelledJob(page: Page): PageJob | null {
  const body = page.html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|nav|header|footer|form|svg|select|iframe|button)\b[\s\S]*?<\/\1>/gi, (block, tag: string) =>
      // The title is often inside a <header>.
      tag.toLowerCase() === "header" ? (block.match(/<h1\b[\s\S]*?<\/h1>/gi) ?? []).join("") : " ");
  const h1s = [...body.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)];
  const hit = h1s.find((m) => {
    const t = htmlToPlainText(m[1]);
    return t.length >= 4 && t.length <= 140 && !NOT_A_TITLE.test(t) && !/[{}]/.test(t);
  });
  if (!hit) return null;
  const title = htmlToPlainText(hit[1]).replace(/\s+/g, " ");
  const all = textLines(body);

  const found: Record<Label, string[]> = { location: [], salary: [], closes: [], posted: [], hours: [], contract: [], reference: [] };
  const labelOf = (s: string) => LABELS.find(([, re]) => re.test(s.trim()))?.[0];
  all.forEach((line, i) => {
    const colon = line.indexOf(":");
    const inline = colon > 0 && colon < 30 ? labelOf(line.slice(0, colon)) : undefined;
    const alone = labelOf(line.replace(/\s*:\s*$/, ""));
    const next = all[i + 1]?.replace(/^:\s*/, "");
    const value = inline && line.slice(colon + 1).trim() ? line.slice(colon + 1).trim() : alone && next && !labelOf(next.replace(/\s*:\s*$/, "")) ? next : "";
    const key = inline ?? alone;
    if (key && value && value.length <= 160 && !found[key].includes(value)) found[key].push(value);
  });
  // A list of jobs repeats its labels with different values.
  if (found.closes.length > 2 || found.salary.length > 3 || found.location.length > 3 || found.reference.length > 2) return null;
  const location = found.location[0];
  if (!location || ![found.salary, found.closes, found.hours, found.contract, found.reference, found.posted].some((v) => v.length > 0)) return null;

  // The advert runs from its title to whatever follows it.
  const start = hit.index! + hit[0].length;
  const blocks = lineBreaks(body.slice(start)).split("\n");
  let length = 0;
  const end = blocks.findIndex((b) => {
    const t = htmlToPlainText(b).trim();
    length += t.length;
    return length > 400 && t.length < 60 && END.test(t);
  });
  const description = cleanHtml(blocks.slice(0, end < 0 ? undefined : end).join("\n")).replace(/<img\b[^>]*>/gi, "").replace(/(?:\s*\n\s*)+/g, "\n");
  const text = htmlToPlainText(description);
  if (text.length < 400 || text.length > 25_000) return null;
  const employmentType = employmentOf([...found.contract, ...found.hours].join(" ; "), title, text);
  if (!employmentType) return null;
  const closes = found.closes.map(ukDate).find(Boolean) ?? null;
  // A deadline we can't read could already have passed.
  if (found.closes.length > 0 && !closes && !/ongoing|open|until filled|no (?:closing|expiry)|n\/a|asap/i.test(found.closes.join(" "))) return null;
  return { title, location, description, employmentType, pay: found.salary.length === 1 ? labelledPay(found.salary[0]) : null, posted: found.posted.map(ukDate).find(Boolean) ?? null, closes };
}

const ABROAD = /\b(?:(?<!northern )ireland|usa|united states|canada|australia|new zealand|france|germany|spain|italy|india|poland|netherlands|belgium|singapore|dubai|uae|south africa|ontario|japan)\b/i;
export const POSTCODE_IN_TEXT = /\b([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})\b/;

/** The UK town a labelled location names, or null when it isn't clear. */
export function ukTown(location: string, places: { named(name: string): { town: string } | null }): string | null {
  if (ABROAD.test(location)) return null;
  const parts = location.split(/[,|/;()–—•]|\s-\s|-based|\b(?:and|or|hybrid|remote)\b/i).map((s) => s.trim()).filter((s) => s.length > 2);
  for (const part of parts) {
    const place = places.named(part);
    if (place) return place.town;
  }
  return null;
}

/** Recruiters write about "our client" as an employer. Care companies have
 *  clients too, so the words alone are not enough. */
const AGENCY_TALK = /\bour client,|\bour client(?:'s|’s) (?:office|site|team|business|company)|\bour client (?:is|are) (?:currently |now |actively )?(?:looking|seeking|recruiting|hiring|one of|an? (?:(?:[\w-]+ )?(?:market )?leader|leading|well|established|growing|global|national|market|fast|large|small|successful|reputable|prestigious|[\w-]+ (?:company|business|firm|organisation|manufacturer)))|\bon behalf of (?:a|our) client\b|\babout the client\b|application to our client\b|\b(?:as|is) an? (?:employment|recruitment) (?:agency|business)\b/i;

export const soundsLikeRecruiter = (texts: string[]) =>
  texts.length > 0 && texts.filter((t) => AGENCY_TALK.test(t)).length * 3 >= texts.length;
