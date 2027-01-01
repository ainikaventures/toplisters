/**
 * Reads the jobs a company publishes itself: the public feed of its hiring
 * system, or the schema.org details on its own job pages. No database here.
 */
import { extractJobPostings } from "@/lib/sources/jsonld/extract";
import { normalizeJobPosting } from "@/lib/sources/jsonld/normalize";
import type { NormalizedJob } from "@/lib/sources/types";
import { htmlToPlainText } from "@/lib/sources/utils";
import { slugify } from "@/lib/slug";
import { readLabelledJob, soundsLikeRecruiter } from "./job-page";
import { companyKey } from "./names";
import { careersLinks, isMissing, readBody, readPage, visibleText, type Page } from "./website";

type Node = Record<string, unknown>;
export interface Posting {
  url: string;
  node: Node;
  workMode?: NormalizedJob["workMode"];
  /** Read from an ordinary page: its location is as written, and still has to
   *  be matched to a UK town. */
  labelled?: { location: string };
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const place = (city: unknown, region: unknown, country: unknown) => ({
  address: { addressLocality: str(city), addressRegion: str(region), addressCountry: str(country) },
});

interface Feed {
  /** The account, from a link or a page that uses this system. */
  find: RegExp[];
  url: (id: string) => string;
  read: (body: string) => Posting[];
}

const list = (body: string, key: string) => ((JSON.parse(body) as Record<string, Node[] | undefined>)[key] ?? []);

const FEEDS: Record<string, Feed> = {
  workable: {
    find: [
      /apply\.workable\.com\/(?!(?:j|api|assets|static)\/)([a-z0-9][a-z0-9-]*)/i,
      /\/\/(?!(?:www|apply|jobs|help|resources|get|careers|status)\.)([a-z0-9][a-z0-9-]*)\.workable\.com/i,
      /whr_embed\s*\(\s*["']?(\d+)/, // a list embedded in the company's own page
    ],
    url: (id) => `https://apply.workable.com/api/v1/widget/accounts/${id}?details=true`,
    read: (body) =>
      list(body, "jobs").map((j) => ({
        url: String(j.url),
        workMode: j.telecommuting === true ? "remote" : undefined,
        node: {
          title: j.title, description: j.description, datePosted: j.published_on, employmentType: j.employment_type,
          occupationalCategory: str(j.function) ?? str(j.department), jobLocation: place(j.city, j.state, j.country),
        },
      })),
  },
  recruitee: {
    find: [/\/\/(?!(?:www|api|careers-analytics|assets|docs|support)\.)([a-z0-9-]+)\.recruitee\.com/i],
    url: (id) => `https://${id}.recruitee.com/api/offers/`,
    read: (body) =>
      list(body, "offers").map((j) => {
        const pay = (j.salary ?? {}) as Node;
        const type = String(j.employment_type_code ?? "");
        return {
          url: String(j.careers_url),
          workMode: j.remote === true ? "remote" : j.hybrid === true ? "hybrid" : j.on_site === true ? "onsite" : undefined,
          node: {
            title: j.title, description: [j.description, j.requirements].filter(Boolean).join("\n"),
            datePosted: str(j.published_at)?.replace(" UTC", "Z").replace(" ", "T"), validThrough: str(j.close_at)?.replace(" UTC", "Z").replace(" ", "T"),
            employmentType: /intern/.test(type) ? "intern" : /parttime/.test(type) ? "part_time" : /freelance/.test(type) ? "contract" : /fixed|temp/.test(type) ? "temporary" : /fulltime/.test(type) ? "full_time" : undefined,
            occupationalCategory: str(j.department), jobLocation: place(j.city, j.state_name, j.country_code),
            baseSalary: { currency: pay.currency, value: { minValue: pay.min, maxValue: pay.max, unitText: pay.period } },
          },
        };
      }),
  },
  teamtailor: {
    // Companies often use their own address for this one, so the account is a host.
    find: [/\b((?!www\.|app\.|api\.|assets|images|scripts|support\.)[a-z0-9-]+(?:\.[a-z]{2})?\.teamtailor\.com)/i],
    url: (host) => `https://${host}/jobs.json`,
    read: (body) => list(body, "items").flatMap((j) => (j._jobposting ? [{ url: String(j.url), node: j._jobposting as Node }] : [])),
  },
};

/** "workable:acme" if a page or link shows the company uses a feed we can read. */
export function feedOn(page: Page): string | null {
  for (const text of [page.url, page.html])
    for (const [name, feed] of Object.entries(FEEDS)) {
      const id = feed.find.map((re) => text.match(re)?.[1]).find(Boolean);
      if (id) return `${name}:${id.toLowerCase()}`;
    }
  if (/teamtailor-cdn/i.test(page.html)) return `teamtailor:${new URL(page.url).hostname}`;
  return null;
}

export const parseFeed = (name: string, body: string): Posting[] => FEEDS[name].read(body);

const JOB_LINK = /\/(jobs?|vacanc(y|ies)|careers?|positions?|openings?|roles?|opportunit(y|ies)|job-details?|postings?)\/[^?#]*[a-z0-9-]{6,}|[?&](job|vacancy)_?(id|ref)=/i;

/** Links on a careers page that look like single jobs. */
export function jobLinks(page: Page): string[] {
  const out = new Set<string>();
  for (const m of page.html.matchAll(/<a\b[^>]*?href=["']([^"'#]+)/gi)) {
    try {
      const url = new URL(m[1].replace(/&amp;/g, "&"), page.url);
      url.hash = "";
      for (const k of [...url.searchParams.keys()]) if (/^utm_/.test(k)) url.searchParams.delete(k);
      if (/^https?:$/.test(url.protocol) && JOB_LINK.test(url.href) && url.href !== page.url && !/linkedin|facebook|indeed|twitter|cdn-cgi/.test(url.href)) out.add(url.href);
    } catch {}
  }
  return [...out];
}

const META = /<meta[^>]*content=(["'])(.*?)\1[^>]*>/gi;

/** Recruiters advertise other employers' jobs, so theirs are not "direct". */
export function isRecruiterSite(page: Page, home = false): boolean {
  const head = [page.html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1], ...[...page.html.matchAll(/<meta[^>]+(?:name|property)=["'](?:og:)?(?:description|title)["'][^>]*>/gi)].map((m) => m[0])].join(" ");
  // An employer may title its careers page "Recruitment", but not its home page.
  if (home && /\brecruitment\b|talent solutions|\bjobs, .*\bjobs\b|(hiring or|and) job ?(hunting|seeking)|\bjob ?seekers\b/i.test(visibleText(head.replace(META, " $2 ")))) return true;
  return /recruitment (agency|agencies|consultan\w+|specialists?|compan(y|ies)|firm|partners?|services|experts?|solutions)|recruiters?\b|staffing|executive search|headhunt|(teaching|supply|nursing|employment|job) agency|specialist recruit|temporary and permanent/i.test(visibleText(head.replace(META, " $2 ")));
}

const open = (node: Node) => !str(node.validThrough) || !(new Date(String(node.validThrough)).getTime() < Date.now() - 864e5);

/** Our own record of a posting. Null when it lacks something we would have to guess. */
export function toJob({ url, node, workMode, labelled }: Posting, company: { id: string; name: string; website: string | null }): NormalizedJob | null {
  const posted = str(node.datePosted);
  // No date, or a placeholder such as 1970.
  const noDate = labelled !== undefined && !posted;
  if (!noDate && (!posted || !(new Date(posted).getTime() > Date.UTC(2015, 0)))) return null;
  if (!open(node)) return null;
  const title = htmlToPlainText(str(node.title));
  if (!title || /\bcareers$/i.test(title)) return null; // the site's name, not a job's
  const job = normalizeJobPosting({ ...node, title, url, identifier: url, hiringOrganization: { name: company.name } }, url, {
    name: COMPANY_SITE, displayName: "", attribution: "", homeUrl: url, sitemapUrls: [], detailUrlPattern: /./,
  });
  if (!job || job.locationText === "Unknown" || job.descriptionText.length < 100) return null;
  return {
    ...job,
    postedDateKnown: !noDate,
    sourceId: `${company.id}:${url}`.slice(0, 500),
    companyDomain: company.website ? new URL(company.website).hostname.replace(/^www\./, "") : null,
    // "onsite" is only a default there.
    workMode: workMode ?? (job.workMode === "remote" ? "remote" : "unknown"),
  };
}

/** A job open in several towns is listed once for each, all with one address.
 *  Give each town its own record; the first keeps the plain address. */
export function perTown(jobs: NormalizedJob[]): NormalizedJob[] {
  const seen = new Set<string>();
  return jobs.flatMap((job) => {
    const id = seen.has(job.sourceId) ? `${job.sourceId.slice(0, 420)}#${slugify(job.locationText).slice(0, 78)}` : job.sourceId;
    if (seen.has(id)) return [];
    seen.add(id);
    return [{ ...job, sourceId: id }];
  });
}

export const COMPANY_SITE = "company_site";

export type ReadResult =
  /** `listed`: every address the site shows as a job, or null when `postings`
   *  is already the full list. */
  | { feed: string; postings: Posting[]; listed: Set<string> | null }
  | { feed: null; reason: "unreadable" | "recruiter" | "no job details" };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const MAX_PAGES = 80;
const MAX_AGAIN = 40;

/** Some systems (Eploy) split the advert between several fields. */
export function withFullText(node: Node): Node {
  if (htmlToPlainText(str(node.description)).length >= 200) return node;
  const parts = [node.description, node.responsibilities, node.qualifications, node.experienceRequirements, node.jobBenefits].flatMap((v) => str(v) ?? []);
  return { ...node, description: [...new Set(parts)].join("\n") };
}

export async function readJobPage(url: string): Promise<Posting | "gone" | "failed"> {
  const page = await readPage(url);
  if (page === "blocked") return "failed";
  // A slow or broken page is no proof that the job has closed.
  if (!page) return (await isMissing(url)) ? "gone" : "failed";
  const node = extractJobPostings(page.html)[0] as Node | undefined;
  if (node) return open(node) ? { url, node: withFullText(node) } : "gone";
  const job = readLabelledJob(page);
  if (!job) return "gone";
  const labelled = {
    title: job.title, description: job.description, datePosted: job.posted, validThrough: job.closes, employmentType: job.employmentType,
    ...(job.pay ? { baseSalary: { currency: "GBP", value: job.pay } } : {}),
  };
  return open(labelled) ? { url, node: labelled, labelled: { location: job.location } } : "gone";
}

async function readFeed(feed: string): Promise<ReadResult> {
  const [name, id] = [feed.slice(0, feed.indexOf(":")), feed.slice(feed.indexOf(":") + 1)];
  const body = await readBody(FEEDS[name].url(id));
  if (!body) return { feed: null, reason: "unreadable" };
  try {
    return { feed, postings: parseFeed(name, body), listed: null };
  } catch {
    return { feed: null, reason: "unreadable" };
  }
}

/** "careers.acme.co.uk" and "www.acme.co.uk" are one owner. */
export function siteOwner(url: string): string {
  const parts = new URL(url).hostname.split(".");
  return parts.slice(/^(co|org|ac|gov|nhs|ltd|plc|sch|net|me)$/.test(parts[parts.length - 2]) ? -3 : -2).join(".");
}

/** Which section of a site a page is in: /jobs/sales/baker-12 → acme.co.uk/jobs/sales. */
export function section(url: string): string {
  const { hostname, pathname } = new URL(url);
  const dirs = pathname.split("/").filter(Boolean).slice(0, -1).filter((d) => !/\d/.test(d));
  return [hostname, ...dirs.slice(0, 3)].join("/");
}

/** Job addresses in a site's sitemap. */
async function sitemapJobs(origin: string): Promise<string[]> {
  const robots = (await readBody(`${origin}/robots.txt`)) ?? "";
  const named = [...robots.matchAll(/^sitemap:\s*(\S+)/gim)].map((m) => m[1]);
  const todo = (named.length ? named : [`${origin}/sitemap.xml`]).slice(0, 3);
  const out = new Set<string>();
  const jobby = (u: string) => Number(/job|vacanc|career|position|role/i.test(u));
  for (let read = 0; todo.length && read < 8; read++) {
    const url = todo.shift()!;
    if (!URL.canParse(url)) continue;
    const xml = await readBody(url);
    if (!xml) continue;
    const locs = [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)/g)].map((m) => m[1].replace(/&amp;/g, "&")).filter((u) => URL.canParse(u));
    if (/<sitemapindex/i.test(xml)) todo.unshift(...locs.sort((a, b) => jobby(b) - jobby(a)).slice(0, 6));
    else for (const u of locs) if (JOB_LINK.test(u) && siteOwner(u) === siteOwner(origin)) out.add(u);
  }
  return [...out];
}

/** Is this posting the company's own? On its own site, yes. On a job site shared
 *  by many employers, only if the posting names it. */
export function isTheirs({ url, node }: Posting, company: { name: string; website: string | null }): boolean {
  if (company.website && siteOwner(url) === siteOwner(company.website)) return true;
  // blenheimschoolscareers.com, or acme-homes.jobsite.com
  const joined = companyKey(company.name).replace(/ /g, "");
  if (joined.length >= 7 && new URL(url).hostname.replace(/^(www|careers?|jobs?)\./, "").replace(/-/g, "").startsWith(joined)) return true;
  const employer = companyKey(String((node.hiringOrganization as Node | undefined)?.name ?? ""));
  const key = companyKey(company.name);
  return employer.length > 2 && (` ${employer} `.includes(` ${key} `) || ` ${key} `.includes(` ${employer} `));
}

/** Every job a company publishes, starting from its careers page. `have` holds
 *  the addresses we already list. Of those, only `again` are opened, last. */
export async function readCompanyJobs(
  company: { name: string; website: string | null; careersUrl: string },
  known: string | null,
  have: ReadonlySet<string> = new Set(),
  again: readonly string[] = [],
): Promise<ReadResult> {
  const { website, careersUrl } = company;
  if (known && known !== "page") return readFeed(known);
  if (!known && website) {
    const home = await readPage(website);
    if (home && home !== "blocked" && isRecruiterSite(home, true)) return { feed: null, reason: "recruiter" };
  }
  const linked = feedOn({ url: careersUrl, html: "" });
  if (linked) return readFeed(linked);
  const first = await readPage(careersUrl);
  if (!first || first === "blocked") return { feed: null, reason: "unreadable" };
  if (isRecruiterSite(first)) return { feed: null, reason: "recruiter" };
  const pages = [first];
  let feed = feedOn(first);
  const bare = (u: string) => u.replace(/[?#].*$/, "").replace(/\/$/, "");
  const seen = new Set([first.url, careersUrl, ...(website ? [website] : [])].map(bare));
  // The list of jobs is often one more click away, so try the likeliest links.
  const lists = (u: string) => Number(/vacanc|\/jobs?\b|current|opening|search|roles/i.test(u));
  const links = careersLinks(first).filter((l) => !seen.has(bare(l)) && !!seen.add(bare(l)));
  for (const next of links.sort((a, b) => lists(b) - lists(a)).slice(0, 3)) {
    if (feed) break;
    const page = await readPage(next);
    if (page && page !== "blocked") pages.push(page);
    feed = feedOn({ url: next, html: page && page !== "blocked" ? page.html : "" });
  }
  if (feed) return readFeed(feed);

  const listed = new Set(pages.flatMap(jobLinks));
  for (const origin of new Set(pages.map((p) => new URL(p.url).origin))) for (const u of await sitemapJobs(origin)) listed.add(u);
  for (const p of pages) listed.delete(p.url);
  // Articles and team pages look like jobs from their address alone, so open two
  // pages in each part of the site and keep to the parts that hold jobs.
  const sections = new Map<string, string[]>();
  for (const u of listed) sections.set(section(u), [...(sections.get(section(u)) ?? []), u]);
  const good = new Set([...have].map(section));
  const postings: Posting[] = [];
  const read = async (url: string) => {
    const hit = await readJobPage(url);
    await sleep(500);
    if (typeof hit !== "object" || !isTheirs(hit, company)) return false;
    postings.push(hit);
    return true;
  };
  const likely = (s: string) => Number(/\/(jobs?|vacanc|role|position|opening)/i.test(s));
  const tried = new Set<string>();
  const toTry = [...sections].filter(([s]) => !good.has(s)).sort((a, b) => likely(b[0]) - likely(a[0]) || b[1].length - a[1].length).slice(0, 5);
  for (const [name, urls] of toTry)
    // Ordinary careers pages mix jobs with pages about the company.
    for (const url of new Set(urls.length <= 6 ? urls : [0, 0.25, 0.5, 0.75].map((at) => urls[Math.floor(urls.length * at)]))) {
      tried.add(url);
      if (await read(url)) {
        good.add(name);
        break;
      }
    }
  if (good.size === 0) return { feed: null, reason: "no job details" };
  const rest = [...good].flatMap((s) => sections.get(s) ?? []).filter((u) => !tried.has(u) && !have.has(u));
  let misses = 0;
  for (const url of rest.slice(0, MAX_PAGES)) {
    misses = (await read(url)) ? 0 : misses + 1;
    if (misses >= 12) break; // the rest have probably closed
  }
  const employers = new Set(postings.map((p) => String((p.node.hiringOrganization as Node | undefined)?.name ?? "").toLowerCase()));
  if (employers.size > 3 || soundsLikeRecruiter(postings.map((p) => String(p.node.description ?? "")))) return { feed: null, reason: "recruiter" };
  for (const url of again.filter((u) => listed.has(u) && !tried.has(u)).slice(0, MAX_AGAIN)) await read(url);
  return { feed: "page", postings, listed };
}

/** Adverts change after they are posted, so each is opened again about once a week. */
export function dueAgain(id: string, now = new Date()): boolean {
  const day = Math.floor(now.getTime() / 864e5);
  return ([...id].reduce((n, c) => n + c.charCodeAt(0), 0) + day) % 7 === 0;
}
