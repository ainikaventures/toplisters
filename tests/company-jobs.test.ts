import { test } from "node:test";
import assert from "node:assert/strict";
import { dueAgain, feedOn, isRecruiterSite, isTheirs, jobLinks, parseFeed, perTown, section, siteOwner, toJob, withFullText } from "../lib/companies/feeds";
import { readLabelledJob, labelledPay, soundsLikeRecruiter, ukDate, ukTown } from "../lib/companies/job-page";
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

const advert = (details: string, title = "Health Coach") => page(`<header><h1>${title}</h1></header><nav>Jobs</nav>${details}${text.repeat(2)}<h3>Similar jobs</h3><p>Chef</p>`, "https://www.acme.co.uk/careers/health-coach/");
const labels = "<p><strong>Location:</strong> Leeds-based, hybrid</p><dl><dt>Salary</dt><dd>£30,880 per annum</dd></dl><p>Hours: Part-time, 20 hours per week</p><p>Closing date: Tuesday 5<sup>th</sup> January 2027</p>";

test("an ordinary page is read as a job only from what it labels", () => {
  const job = readLabelledJob(advert(labels))!;
  assert.equal(job.title, "Health Coach");
  assert.equal(job.location, "Leeds-based, hybrid");
  assert.equal(job.employmentType, "part_time");
  assert.equal(job.closes, "2027-01-05");
  assert.equal(job.posted, null);
  assert.match(job.description, /30,880/);
  assert.doesNotMatch(job.description, /Chef|<nav/);
  assert.equal(readLabelledJob(advert("<p>Location: Leeds</p>")), null); // nothing else says it is a job
  assert.equal(readLabelledJob(advert(labels, "Our careers")), null);
  assert.equal(readLabelledJob(advert("<p>Location: Leeds</p><p>Salary: £30,000</p>")), null); // hours not stated
  assert.equal(readLabelledJob(advert(labels + "<p>Closing date: 6 Jan 2027</p><p>Closing date: 7 Jan 2027</p>")), null); // a list of jobs
});

test("a job without a posting date says so", () => {
  const { description, employmentType } = readLabelledJob(advert(labels))!;
  const posting = { url: "https://www.acme.co.uk/careers/health-coach/", node: { title: "Health Coach", description, employmentType, jobLocation: { address: { addressLocality: "Leeds", addressCountry: "GB" } } } };
  assert.equal(toJob({ ...posting, labelled: { location: "Leeds" } }, acme)!.postedDateKnown, false);
  assert.equal(toJob(posting, acme), null); // a feed without a date is still refused
});

test("British dates", () => {
  assert.equal(ukDate("03/01/2027"), "2027-01-03");
  assert.equal(ukDate("21st December 2026"), "2026-12-21");
  assert.equal(ukDate("8 days ago"), null);
  assert.equal(ukDate("31/02/2027"), null);
});

test("a location counts only when it names a UK town", () => {
  const places = { named: (name: string) => (["Leeds", "York"].includes(name) ? { town: name } : null) };
  assert.equal(ukTown("Leeds-based – hybrid", places), "Leeds");
  assert.equal(ukTown("New York", places), null);
  assert.equal(ukTown("York, Canada", places), null);
  assert.equal(ukTown("Various", places), null);
});

test("adverts that mostly speak of a client are a recruiter's", () => {
  assert.equal(soundsLikeRecruiter(["Our client is a leading bakery", "Join our team"]), true);
  assert.equal(soundsLikeRecruiter(["Vida operates as an employment business"]), true);
  assert.equal(soundsLikeRecruiter(["No recruitment agency calls, please. We build roads for our clients."]), false);
  assert.equal(soundsLikeRecruiter(["Support our client at home in Cardiff"]), false); // a care company
  assert.equal(soundsLikeRecruiter(["Join our team", "You will bake", "We bake", "We sell"]), false);
});

test("advert text split between fields is put together", () => {
  assert.match(String(withFullText({ description: "Hello", qualifications: text, jobBenefits: "Pension" }).description), /Hello[\s\S]*bakery line[\s\S]*Pension/);
  assert.equal(withFullText({ description: text, jobBenefits: "Pension" }).description, text);
});

test("a job site with the company's own name in its address is theirs", () => {
  const blenheim = { name: "Blenheim Schools", website: "https://www.blenheimschools.com" };
  assert.equal(isTheirs({ url: "https://blenheimschoolscareers.com/job?id=1", node: {} }, blenheim), true);
  assert.equal(isTheirs({ url: "https://www.schooljobs.com/job?id=1", node: {} }, blenheim), false);
});

test("labelled pay is kept only when it is plain", () => {
  assert.deepEqual(labelledPay("£14.87 per hour"), { minValue: 14.87, maxValue: 14.87, unitText: "hour" });
  assert.deepEqual(labelledPay("£25,000 - £34,000 pa"), { minValue: 25000, maxValue: 34000, unitText: "year" });
  assert.deepEqual(labelledPay("Up to £30k per annum"), { minValue: null, maxValue: 30000, unitText: "year" });
  assert.equal(labelledPay("£18,750 per annum (£30,385 FTE)"), null);
  assert.equal(labelledPay("£30,000"), null); // for what period?
  assert.equal(labelledPay("Competitive"), null);
});

test("a job open in several towns keeps every town", () => {
  const both = ["Romford", "Ilford", "Ilford"].map((city) => toJob(parseFeed("workable", workable({ city, state: "England" }))[0], acme)!);
  const ids = perTown(both).map((j) => j.sourceId);
  assert.deepEqual(ids, ["c1:https://apply.workable.com/j/A1", "c1:https://apply.workable.com/j/A1#ilford-england-united-kingdom"]);
});

test("each known job is opened again once a week", () => {
  const week = Array.from({ length: 7 }, (_, d) => new Date(Date.UTC(2027, 0, 1 + d, 12)));
  for (const id of ["cmyap9a7e004w0uofi1kp4a7r", "cmybw3gkv000w0uld30acjg7l"]) assert.equal(week.filter((d) => dueAgain(id, d)).length, 1);
});
