/**
 * Find a company's own website, its careers page and the hiring system behind
 * it. A site is accepted only if the site itself names the company and shows it
 * is in the UK; otherwise the result is null and the profile shows no website.
 */
import { promises as dns } from "node:dns";
import type { AtsPlatform } from "@/lib/sources/ats-registry";
import { companyKey } from "./names";
import { numbersOnSite } from "./registry-match";

const UA = "Mozilla/5.0 (compatible; ToplistersBot/1.0; +https://toplisters.xyz)";
const MAX_BYTES = 2_000_000;

export interface Page {
  url: string;
  html: string;
}

const unescapeHtml = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&#0?39;|&apos;|&rsquo;|&#8217;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;|&#160;/g, " ");
const words = (s: string) => unescapeHtml(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f'’]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
const has = (text: string, phrase: string) => ` ${text} `.includes(` ${phrase} `);
export const visibleText = (html: string) => unescapeHtml(html.replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");

const PARKED = /domain (name )?(is |may be )?(for sale|parked)|buy this domain|this domain (has|is) (expired|available)|website coming soon|account suspended|domain registered (at|with)|domain details page/i;
const UK_WORDS = /registered in (england|scotland|wales|northern ireland)|united kingdom|\+44/i;
const UK_FORMS = /\bUK\b|\b0(1|2|3|8)\d{2,3}[ )]|\b[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2}\b/;

const titleOf = (page: Page) => words(page.html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");

const siteNameOf = (page: Page) => page.html.match(/<meta[^>]+property=["']og:site_name["'][^>]*content=["']([^"']+)/i)?.[1] ?? "";
const rawTitles = (page: Page) => [siteNameOf(page), page.html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? ""].map((t) => unescapeHtml(t).trim()).filter(Boolean);

/** Does this home page belong to this company? */
export function isCompanySite(page: Page, name: string, hinted = false): boolean {
  const key = companyKey(name);
  if (!key) return false;
  const text = visibleText(page.html);
  if (text.length < 200 || PARKED.test(text.slice(0, 5000))) return false;
  const host = new URL(page.url).hostname;
  if (!host.endsWith(".uk") && !UK_WORDS.test(text) && !UK_FORMS.test(text)) return false;

  const title = titleOf(page);
  // A holding page is often titled with its own address.
  if (title === words(host) || title === words(host.replace(/^www\./, ""))) return false;
  const siteName = words(siteNameOf(page));
  // "Allistoncare" and "Alliston Care" are one name, if it is long enough to be distinctive.
  const joined = key.replace(/ /g, "");
  const named = has(title, key) || has(siteName, key) || (joined.length >= 8 && title.replace(/ /g, "").startsWith(joined));
  // A guessed address needs more than a matching title when the name is one
  // ordinary word: drive.co.uk is not every company called Drive.
  const body = words(text);
  const legal = ["ltd", "limited", "plc", "llp", "group", "uk"].some((l) => has(body, `${key} ${l}`)) ||
    new RegExp(`(?:©|\\(c\\)|copyright)[^.|]{0,40}\\b${key.replace(/ /g, "[^a-z0-9]+")}\\b`, "i").test(text);
  if (hinted) return named || legal;
  if (key.includes(" ") || key.length >= 10) return named;
  return key.length > 5 && named && legal;
}

/** Addresses worth trying for a name. */
export function guessDomains(name: string): string[] {
  // Some companies are advertised as their address: "AO.com".
  const own = name.trim().toLowerCase().match(/^[a-z0-9-]+\.(com|co\.uk|org\.uk|org|uk)$/)?.[0];
  if (own) return [own];
  const parts = companyKey(name).split(" ").filter(Boolean);
  const joined = parts.join("");
  if (joined.length < 3 || joined.length > 40) return [];
  const council = joined.match(/^(.+?)(city|county|borough|district|metropolitanborough)?council$/);
  if (council) return [`${council[1]}.gov.uk`];
  const police = joined.match(/^(.+?)(police|constabulary)$/);
  if (police) return [`${police[1]}.police.uk`];
  const bases = [...new Set([joined, parts.join("-")])];
  return [...bases.map((b) => `${b}.co.uk`), ...bases.map((b) => `${b}.com`), `${joined}.org.uk`, `${joined}.uk`];
}

const CAREERS_TEXT = /^(careers?|jobs?|vacanc(y|ies)|current vacancies|work (with|for|at) (us|.{2,25})|join (us|our team|the team)|join .{2,25}|we.?re hiring|careers? (at|with) .{2,30}|job opportunities|opportunities|recruitment)$/i;
const CAREERS_PATH = /\/(careers?|jobs?|vacancies|current-vacancies|work-(with|for)-us|join-us|join-our-team|working-(with|for|at)-[a-z-]+|recruitment)(\/|\.html?|\.aspx|\.php)?$/i;

/** Links on a page, best careers link first. */
export function careersLinks(page: Page): string[] {
  const scored = new Map<string, number>();
  for (const m of page.html.matchAll(/<a\b[^>]*?href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let url: URL;
    try {
      url = new URL(unescapeHtml(m[1]), page.url);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(url.protocol)) continue;
    const label = visibleText(m[2]).trim();
    const host = url.hostname;
    const sub = /^(careers?|jobs?|vacancies|apply|recruitment)\./.test(host);
    const score = (CAREERS_TEXT.test(label) ? 2 : 0) + (CAREERS_PATH.test(url.pathname) ? 2 : 0) + (sub ? 2 : 0) + (detectPlatform(url.href) ? 3 : 0);
    if (score < 2 || /\/(account|login|sign-?in|register|rewards)\b/i.test(url.pathname) || /linkedin|indeed|facebook|glassdoor|twitter|\/\/x\.com/.test(url.href)) continue;
    scored.set(url.href, Math.max(scored.get(url.href) ?? 0, score));
  }
  return [...scored].sort((a, b) => b[1] - a[1]).map(([href]) => href);
}

/** The page most likely to give the company's registration number. */
export function legalLink(page: Page): string | null {
  const links = [...page.html.matchAll(/<a\b[^>]*?href=["']([^"'#]+)["']/gi)].flatMap((m) => {
    try {
      const url = new URL(unescapeHtml(m[1]), page.url);
      return url.origin === new URL(page.url).origin ? [url] : [];
    } catch {
      return [];
    }
  });
  for (const re of [/legal|imprint/i, /terms/i, /privacy/i, /contact/i]) {
    const hit = links.find((l) => re.test(l.pathname) && !/\.pdf$/i.test(l.pathname));
    if (hit) return hit.href;
  }
  return null;
}

export interface Platform {
  name: string;
  /** Set when we already read this system's feed. */
  board?: { platform: AtsPlatform; slug: string };
}

const BOARDS: [AtsPlatform, string, RegExp][] = [
  ["greenhouse", "Greenhouse", /(?:job-boards|boards)(?:\.eu)?\.greenhouse\.io\/(?:embed\/job_board(?:\/js)?\?for=)?([a-z0-9_-]+)/i],
  ["lever", "Lever", /jobs\.lever\.co\/([a-z0-9_.-]+)/i],
  ["ashby", "Ashby", /jobs\.ashbyhq\.com\/([a-z0-9_.%-]+)/i],
  ["smartrecruiters", "SmartRecruiters", /(?:careers|jobs)\.smartrecruiters\.com\/([a-z0-9_-]+)/i],
];
const WORKDAY = /([a-z0-9_-]+)\.(wd\d+)\.myworkdayjobs\.com\/(?:[a-z]{2}-[A-Z]{2}\/)?([A-Za-z0-9_-]+)/;
const OTHERS: [string, RegExp][] = [
  ["Workable", /apply\.workable\.com\/[a-z0-9-]+/i],
  ["Teamtailor", /[a-z0-9-]+\.teamtailor\.com|teamtailor-cdn/i],
  ["Personio", /[a-z0-9-]+\.jobs\.personio\.(de|com)/i],
  ["BambooHR", /[a-z0-9-]+\.bamboohr\.com\/(careers|jobs)/i],
  ["Pinpoint", /[a-z0-9-]+\.pinpointhq\.com/i],
  ["Recruitee", /[a-z0-9-]+\.recruitee\.com/i],
  ["iCIMS", /[a-z0-9-]+\.icims\.com/i],
  ["Tribepad", /tribepad/i],
  ["Eploy", /eploy\.(net|co\.uk)/i],
  ["Jobtrain", /jobtrain\.co\.uk/i],
  ["NHS Jobs", /jobs\.nhs\.uk/i],
  ["Trac", /trac\.jobs/i],
  ["Oracle", /oraclecloud\.com\/hcmUI|taleo\.net/i],
  ["SuccessFactors", /successfactors\.(com|eu)/i],
  ["Workday", /myworkdayjobs\.com/i],
];
const NOT_A_BOARD = new Set(["embed", "js", "api", "v1", "company", "jobs", "careers", "sr-jobs", "oneclick-ui"]);

/** The hiring system a page or link uses, if it is one we recognise. */
export function detectPlatform(text: string): Platform | null {
  for (const [platform, name, re] of BOARDS) {
    const slug = text.match(re)?.[1];
    if (slug && !NOT_A_BOARD.has(slug.toLowerCase())) return { name, board: { platform, slug: decodeURIComponent(slug) } };
  }
  const wd = text.match(WORKDAY);
  if (wd && wd[3] !== "wday") return { name: "Workday", board: { platform: "workday", slug: `${wd[1]}:${wd[2]}:${wd[3]}` } };
  const other = OTHERS.find(([, re]) => re.test(text));
  return other ? { name: other[0] } : null;
}

/** Whether robots.txt lets us read a path. Only the rules for everyone apply. */
export function robotsAllows(robots: string, path: string): boolean {
  let applies = false;
  let inAgents = false;
  let best = { length: -1, allow: true };
  for (const line of robots.split("\n")) {
    const [, field, value] = line.replace(/#.*/, "").match(/^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i) ?? [];
    if (!field) continue;
    if (/^user-agent$/i.test(field)) {
      if (!inAgents) applies = false;
      inAgents = true;
      if (value === "*" || /^toplistersbot$/i.test(value)) applies = true;
      continue;
    }
    inAgents = false;
    if (!applies || !value || !/^(dis)?allow$/i.test(field)) continue;
    const re = new RegExp("^" + value.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$"));
    const allow = /^allow$/i.test(field);
    if (re.test(path) && (value.length > best.length || (value.length === best.length && allow))) best = { length: value.length, allow };
  }
  return best.allow;
}

async function get(url: string, ms = 8000): Promise<Response | null> {
  try {
    return await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html,*/*;q=0.5" }, redirect: "follow", signal: AbortSignal.timeout(ms) });
  } catch {
    return null;
  }
}

const robotsSeen = new Map<string, { at: number; text: Promise<string | null> }>();

/** A site's robots.txt ("" when it has none), remembered for an hour. */
function robotsFor(origin: string): Promise<string | null> {
  const seen = robotsSeen.get(origin);
  if (seen && Date.now() - seen.at < 36e5) return seen.text;
  if (robotsSeen.size > 5000) robotsSeen.clear();
  const text = get(`${origin}/robots.txt`).then((res) =>
    !res ? null : res.ok && !(res.headers.get("content-type") ?? "").includes("html") ? res.text().catch(() => "") : "",
  );
  robotsSeen.set(origin, { at: Date.now(), text });
  return text;
}

/** Does the site itself say this page doesn't exist? */
export async function isMissing(url: string): Promise<boolean> {
  const res = await get(url);
  return res?.status === 404 || res?.status === 410;
}

/** A public data feed, if the site lets us read it. */
export async function readBody(url: string): Promise<string | null> {
  const target = new URL(url);
  const robots = await robotsFor(target.origin);
  if (robots === null || !robotsAllows(robots, target.pathname)) return null;
  const res = await get(url, 30_000);
  return res?.ok ? res.text().catch(() => null) : null;
}

/** One page. "blocked" means the site is there but won't let us read it; null
 *  that there is no page. */
export async function readPage(url: string): Promise<Page | "blocked" | null> {
  const target = new URL(url);
  const robots = await robotsFor(target.origin);
  if (robots === null) return null; // no such site, or it is down
  if (!robotsAllows(robots, target.pathname)) return "blocked";
  const res = await get(url, 12_000);
  if (res && [401, 403, 429, 503].includes(res.status)) return bare(new URL(res.url || url).hostname) === bare(target.hostname) ? "blocked" : null;
  if (!res?.ok || !(res.headers.get("content-type") ?? "").includes("html")) return null;
  try {
    return { url: res.url || url, html: (await res.text()).slice(0, MAX_BYTES) };
  } catch {
    return null;
  }
}

const bare = (host: string) => host.replace(/^www\./, "").split(".")[0];

/** Some sites build their menu with scripts, so we can't see the careers link. */
async function guessCareersPage(home: string): Promise<string | null> {
  for (const path of ["/careers", "/jobs", "/vacancies", "/work-for-us"]) {
    const page = await readPage(new URL(path, home).href);
    // Many sites answer any address with their home page or "not found".
    if (page && page !== "blocked" && CAREERS_PATH.test(new URL(page.url).pathname) && /career|job|vacanc|work (for|with)|join/.test(titleOf(page))) return page.url;
  }
  return null;
}

/** Most guessed addresses don't exist. Asking first saves waiting for each. */
async function exists(host: string): Promise<boolean> {
  try {
    return (await dns.resolve4(host)).length > 0;
  } catch (error) {
    // Only a clear "no such address" rules it out.
    return !["ENOTFOUND", "ENODATA"].includes((error as NodeJS.ErrnoException).code ?? "");
  }
}

export interface WebsiteResult {
  website: string;
  careersUrl: string | null;
  platform: Platform | null;
  /** Companies House numbers the site gives. */
  numbers: string[];
  /** How the site writes its own name. */
  titles: string[];
}

/** `hint` is a domain (or several) likely to be this company's, such as one a
 *  job source gave us. */
export async function findWebsite(name: string, hint?: string | string[] | null): Promise<WebsiteResult | null> {
  let home: Page | null = null;
  const hints = hint ? [hint].flat() : [];
  const guesses = guessDomains(name);
  const found = await Promise.all(
    [...new Set([...hints, ...guesses])].map(async (domain) => {
      const hosts = [...new Set([domain, `www.${domain.replace(/^www\./, "")}`])];
      const real = await Promise.all(hosts.map(exists));
      return { domain, hosts: hosts.filter((_, i) => real[i]) };
    }),
  );
  for (const { domain, hosts } of found) {
    let page: Page | "blocked" | null = null;
    for (const host of hosts) page ??= await readPage(`https://${host}/`);
    // This may well be their real site, so don't settle for a less likely
    // address: those are often parked, or copies made to mislead.
    if (page === "blocked") return null;
    if (!page) continue;
    if (isCompanySite(page, name, hints.includes(domain))) {
      home = page;
      break;
    }
    if (visibleText(page.html).length < 200 && has(titleOf(page), companyKey(name))) return null; // needs a browser to read
    // A real company of this name with no sign of the UK. Any .uk address left to
    // try is then more likely to be someone else's.
    if (domain.endsWith(".com") && has(titleOf(page), companyKey(name)) && !PARKED.test(visibleText(page.html).slice(0, 5000))) return null;
  }
  if (!home) return null;

  const result: WebsiteResult = { website: new URL(home.url).origin, careersUrl: null, platform: detectPlatform(home.html), numbers: numbersOnSite(visibleText(home.html)), titles: rawTitles(home) };
  if (result.numbers.length === 0) {
    const legal = legalLink(home);
    const page = legal ? await readPage(legal) : null;
    if (page && page !== "blocked") result.numbers = numbersOnSite(visibleText(page.html));
  }
  if (careersLinks(home).length === 0) result.careersUrl = await guessCareersPage(home.url);
  // The first careers page often only introduces the list of jobs, so follow one more link.
  let page: Page | null = home;
  for (let step = 0; step < 2 && page; step++) {
    const guessed: string | null = step === 0 ? result.careersUrl : null;
    const link: string | undefined = guessed ?? careersLinks(page).find((l) => l !== home!.url && l !== result.careersUrl);
    if (!link) break;
    const linked = detectPlatform(link);
    const next: Page | "blocked" | null = linked?.board ? null : await readPage(link);
    page = next === "blocked" ? null : next;
    // A careers link on their own site is still worth keeping if we can't read it.
    if (!next && !linked) break;
    if (step === 0 || linked) result.careersUrl = page?.url ?? link;
    const found = linked ?? (page ? detectPlatform(page.html) : null);
    if (found && !result.platform?.board) result.platform = found;
    if (result.platform?.board) break;
  }
  return result;
}
