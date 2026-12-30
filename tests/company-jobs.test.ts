import { test } from "node:test";
import assert from "node:assert/strict";
import { feedOn, isRecruiterSite, isTheirs, jobLinks, parseFeed, section, siteOwner, toJob } from "../lib/companies/feeds";
import { careersLinks } from "../lib/companies/website";
import { coveredCountries } from "../lib/jobs/replaced-rules";
import { hasPublicPage } from "../lib/jobs/visible";

const page = (html: string, url = "https://careers.acme.co.uk/") => ({ url, html });
const acme = { id: "c1", name: "Acme", website: "https://www.acme.co.uk" };
const text = "<p>You will run the bakery line and lead a team of eight people across two shifts. </p>".repeat(3);

test("finds the hiring feed a careers page uses", () => {
  assert.equal(feedOn(page("", "https://apply.workable.com/ataltd/j/0C7048ACB6")), "workable:ataltd");
  assert.equal(feedOn(page('<a href="https://apply.workable.com/j/0C7048ACB6">')), null);
  assert.equal(feedOn(page('<script src="https://assets-aws.teamtailor-cdn.com/x.js">')), "teamtailor:careers.acme.co.uk");
  assert.equal(feedOn(page('<a href="https://acme.na.teamtailor.com/jobs">')), "teamtailor:acme.na.teamtailor.com");
  assert.equal(feedOn(page('<a href="https://bunq.recruitee.com/o/x">')), "recruitee:bunq");
  assert.equal(feedOn(page('<a href="https://acme.workable.com/jobs/123">')), "workable:acme");
  assert.equal(feedOn(page("<script src='https://www.workable.com/assets/embed.js'></script><script>whr_embed(748137, {detail: 'titles'})</script>")), "workable:748137");
  assert.equal(feedOn(page('"https://careers-analytics.recruitee.com"')), null);
  assert.equal(feedOn(page("<a href='/jobs'>Jobs</a>")), null);
});

const workable = (extra = {}) =>
  JSON.stringify({ jobs: [{ title: "Baker", url: "https://apply.workable.com/j/A1", description: text, published_on: "2026-12-01", employment_type: "Part-time", telecommuting: false, city: "Airdrie", state: "Scotland", country: "United Kingdom", ...extra }] });

test("a feed job keeps what the employer said and guesses nothing", () => {
  const job = toJob(parseFeed("workable", workable())[0], acme)!;
  assert.equal(job.companyName, "Acme");
  assert.equal(job.applyUrl, "https://apply.workable.com/j/A1");
  assert.equal(job.jobType, "part_time");
  assert.equal(job.workMode, "unknown"); // not stated
  assert.match(job.locationText, /^Airdrie, Scotland/);
  assert.equal(job.salaryMin, null);
  assert.equal(toJob(parseFeed("workable", workable({ telecommuting: true }))[0], acme)!.workMode, "remote");
  assert.equal(toJob(parseFeed("workable", workable({ published_on: null }))[0], acme), null); // no date
  assert.equal(toJob(parseFeed("workable", workable({ city: null, state: null, country: null }))[0], acme), null); // no place
});

test("a job page past its closing date is not listed", () => {
  const node = { title: "Baker", description: text, datePosted: "2026-01-01", jobLocation: { address: { addressLocality: "Leeds", addressCountry: "GB" } } };
  const url = "https://careers.acme.co.uk/jobs/baker-123";
  assert.ok(toJob({ url, node }, acme));
  assert.equal(toJob({ url, node: { ...node, title: "P&#038;C Baker &#8211; AWS" } }, acme)!.title, "P&C Baker – AWS");
  assert.equal(toJob({ url, node: { ...node, title: "Acme Careers" } }, acme), null);
  assert.equal(toJob({ url, node: { ...node, datePosted: "1970-01-01" } }, acme), null);
  assert.equal(toJob({ url, node: { ...node, validThrough: "2026-02-01" } }, acme), null);
});

test("job links and careers links", () => {
  assert.deepEqual(
    jobLinks(page('<a href="/jobs/baker-123?utm_source=x">a</a><a href="/about">b</a><a href="https://linkedin.com/jobs/view-1234567">c</a>')),
    ["https://careers.acme.co.uk/jobs/baker-123"],
  );
  assert.deepEqual(careersLinks(page('<a href="/account/create">Join us</a>', "https://www.starbucks.co.uk/")), []);
});

test("recruiters' own sites are not read as employers", () => {
  assert.equal(isRecruiterSite(page("<title>Pioneer | Specialist Recruitment Agency</title>")), true);
  assert.equal(isRecruiterSite(page('<title>Home</title><meta name="description" content="Teaching agency for supply staff">')), true);
  assert.equal(isRecruiterSite(page("<title>Insurance Jobs, Finance Jobs &amp; Pension Jobs - IPS Group UK</title>"), true), true);
  assert.equal(isRecruiterSite(page('<title>Home</title><meta name="description" content="Whether you\u2019re hiring or job hunting, it\'s simple">'), true), true);
  assert.equal(isRecruiterSite(page("<title>Albert Bartlett | Recruitment</title>")), false);
  assert.equal(isRecruiterSite(page("<title>Careers at Home Instead</title><p>No recruitment agencies please</p>")), false);
});

test("copies are hidden only where the employer's own jobs cover them", () => {
  const n = (source: string, country: string, count: number) => ({ source, country, count });
  assert.deepEqual(coveredCountries([n("company_site", "GB", 5), n("adzuna", "GB", 9), n("adzuna", "BR", 9)]).covered, ["GB"]);
  assert.deepEqual(coveredCountries([n("reed", "GB", 9)]), { covered: [], heldBack: [] });
  assert.deepEqual(coveredCountries([n("greenhouse", "GB", 2), n("reed", "GB", 500)]), { covered: [], heldBack: [{ country: "GB", own: 2, copies: 500 }] });
  assert.deepEqual(coveredCountries([n("greenhouse", "ZZ", 2), n("adzuna", "ZZ", 2)]).covered, []);
});

test("a hidden copy has no public page and is not called closed", () => {
  assert.equal(hasPublicPage({ isActive: false, isReplaced: true, moderationStatus: "approved", source: "reed" }), false);
  assert.equal(hasPublicPage({ isActive: false, isReplaced: false, moderationStatus: "approved", source: "reed" }), true);
});

test("on a job site shared by many employers, a job must name the company", () => {
  const job = (url: string, employer?: string) => ({ url, node: employer ? { hiringOrganization: { name: employer } } : {} });
  assert.equal(isTheirs(job("https://careers.acme.co.uk/job/1"), acme), true);
  assert.equal(isTheirs(job("https://schooljobs.com/job/1", "Acme Ltd"), acme), true);
  assert.equal(isTheirs(job("https://schooljobs.com/job/1", "Another School"), acme), false);
  assert.equal(isTheirs(job("https://schooljobs.com/job/1"), acme), false);
  assert.equal(siteOwner("https://careers.acme.co.uk/x"), "acme.co.uk");
  assert.equal(siteOwner("https://jobs.acme.com/x"), "acme.com");
});

test("sections of a site", () => {
  assert.equal(section("https://a.com/uk/en/job/16178/Lead-Engineer"), "a.com/uk/en/job");
  assert.equal(section("https://a.com/careers/our-values"), "a.com/careers");
});
