/**
 * Reads the jobs a company publishes itself: the public feed of its hiring
 * system, or the schema.org details on its own job pages. No database here.
 */
import { extractJobPostings } from "@/lib/sources/jsonld/extract";
import { normalizeJobPosting } from "@/lib/sources/jsonld/normalize";
import type { NormalizedJob } from "@/lib/sources/types";
import { htmlToPlainText } from "@/lib/sources/utils";
import { careersLinks, readBody, readPage, visibleText, type Page } from "./website";

type Node = Record<string, unknown>;
export interface Posting {
  url: string;
  node: Node;
  workMode?: NormalizedJob["workMode"];
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const place = (city: unknown, region: unknown, country: unknown) => ({
  address: { addressLocality: str(city), addressRegion: str(region), addressCountry: str(country) },
});

interface Feed {
  /** The account, from a link or a page that uses this system. */
  find: RegExp;
  url: (id: string) => string;
  read: (body: string) => Posting[];
}

const list = (body: string, key: string) => ((JSON.parse(body) as Record<string, Node[] | undefined>)[key] ?? []);

const FEEDS: Record<string, Feed> = {
  workable: {
    find: /apply\.workable\.com\/(?!(?:j|api|assets|static)\/)([a-z0-9][a-z0-9-]*)/i,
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
    find: /([a-z0-9-]+)\.recruitee\.com/i,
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
            employmentType: /intern/.test(type) ? "intern" : /parttime/.test(type) ? "part_time" : /freelance/.test(type) ? "contract" : /fixed|temp/.test(type) ? "temporary" : "full_time",
            occupationalCategory: str(j.department), jobLocation: place(j.city, j.state_name, j.country_code),
            baseSalary: { currency: pay.currency, value: { minValue: pay.min, maxValue: pay.max, unitText: pay.period } },
          },
        };
      }),
  },
  teamtailor: {
    // Companies often use their own address for this one, so the account is a host.
    find: /\b((?!www\.|app\.|api\.|assets|images|scripts|support\.)[a-z0-9-]+(?:\.[a-z]{2})?\.teamtailor\.com)/i,
    url: (host) => `https://${host}/jobs.json`,
    read: (body) => list(body, "items").flatMap((j) => (j._jobposting ? [{ url: String(j.url), node: j._jobposting as Node }] : [])),
  },
};

/** "workable:acme" if a page or link shows the company uses a feed we can read. */
export function feedOn(page: Page): string | null {
  for (const text of [page.url, page.html])
    for (const [name, feed] of Object.entries(FEEDS)) {
      const id = text.match(feed.find)?.[1];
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
export function toJob({ url, node, workMode }: Posting, company: { id: string; name: string; website: string | null }): NormalizedJob | null {
  const posted = str(node.datePosted);
  // No date, or a placeholder such as 1970.
  if (!posted || !(new Date(posted).getTime() > Date.UTC(2015, 0)) || !open(node)) return null;
  const title = htmlToPlainText(str(node.title));
  if (!title || /\bcareers$/i.test(title)) return null; // the site's name, not a job's
  const job = normalizeJobPosting({ ...node, title, url, identifier: url, hiringOrganization: { name: company.name } }, url, {
    name: COMPANY_SITE, displayName: "", attribution: "", homeUrl: url, sitemapUrls: [], detailUrlPattern: /./,
  });
  if (!job || job.locationText === "Unknown" || job.descriptionText.length < 100) return null;
  return {
    ...job,
    sourceId: `${company.id}:${url}`.slice(0, 500),
    companyDomain: company.website ? new URL(company.website).hostname.replace(/^www\./, "") : null,
    // "onsite" is only a default there.
    workMode: workMode ?? (job.workMode === "remote" ? "remote" : "unknown"),
  };
}

export const COMPANY_SITE = "company_site";

export type ReadResult =
  /** `complete`: every open job is in the list. */
  | { feed: string; postings: Posting[]; complete: boolean }
  | { feed: null; reason: "unreadable" | "recruiter" | "no job details" };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const MAX_PAGES = 40;

export async function readJobPage(url: string): Promise<Posting | "gone" | "failed"> {
  const page = await readPage(url);
  if (page === "blocked") return "failed";
  if (!page) return "gone";
  const node = extractJobPostings(page.html)[0] as Node | undefined;
  return node && open(node) ? { url, node } : "gone";
}

async function readFeed(feed: string): Promise<ReadResult> {
  const [name, id] = [feed.slice(0, feed.indexOf(":")), feed.slice(feed.indexOf(":") + 1)];
  const body = await readBody(FEEDS[name].url(id));
  if (!body) return { feed: null, reason: "unreadable" };
  try {
    return { feed, postings: parseFeed(name, body), complete: true };
  } catch {
    return { feed: null, reason: "unreadable" };
  }
}

/** Every job a company publishes, starting from its careers page. */
export async function readCompanyJobs(careersUrl: string, website: string | null, known: string | null): Promise<ReadResult> {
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
  const next = feed ? undefined : careersLinks(first).find((l) => l !== first.url && l !== careersUrl);
  if (next) {
    const page = await readPage(next);
    if (page && page !== "blocked") pages.push(page);
    feed = feedOn({ url: next, html: page && page !== "blocked" ? page.html : "" });
  }
  if (feed) return readFeed(feed);

  const links = [...new Set(pages.flatMap(jobLinks))].filter((l) => !pages.some((p) => p.url === l)).slice(0, MAX_PAGES);
  const postings: Posting[] = [];
  for (const [i, link] of links.entries()) {
    // Most careers pages also link to articles, so look at a few before giving up.
    if (i === 6 && postings.length === 0) break;
    const hit = await readJobPage(link);
    if (typeof hit === "object") postings.push(hit);
    await sleep(700);
  }
  if (postings.length === 0) return { feed: null, reason: "no job details" };
  const employers = new Set(postings.map((p) => String((p.node.hiringOrganization as Node | undefined)?.name ?? "").toLowerCase()));
  if (employers.size > 3) return { feed: null, reason: "recruiter" };
  return { feed: "page", postings, complete: false };
}
