import { test } from "node:test";
import assert from "node:assert/strict";
import { statedJobType } from "../lib/classify/job-type";
import { parseLocation, pickLocation, splitLocations } from "../lib/geocoding/parse";
import { resolveCountry } from "../lib/geocoding/countries";
import { isCompleteDescription, jobPosting } from "../lib/seo/job-posting";
import { jsonLd } from "../lib/seo/json-ld";
import type { Job } from "../lib/generated/prisma/client";

const NOW = new Date("2026-12-28T12:00:00Z");
const TEXT = "You will clean offices and meeting rooms, restock supplies and report faults to the site manager. ".repeat(4);
const job = (over: Partial<Job> = {}) =>
  ({
    id: "j1", source: "greenhouse", title: "Cleaner", companyName: "Acme", applyUrl: "https://acme.test/apply",
    descriptionHtml: `<p>${TEXT}</p>`, descriptionText: TEXT, postedDate: new Date("2026-12-20"), closingDate: null,
    isActive: true, isUserSubmitted: false, postedDateKnown: true, countryCode: "GB", city: "Leeds", jobType: "unknown", workMode: "onsite", skills: [],
    salaryMin: null, salaryMax: null, salaryCurrency: null, salaryPeriod: null, ...over,
  }) as unknown as Job;
const markup = (over: Partial<Job> = {}) => jobPosting(job(over), "https://t.test", NOW) as any;

test("directApply only when people can apply without a second site", () => {
  assert.equal(markup({ applyUrl: "https://www.reed.co.uk/jobs/1" }).directApply, false);
  assert.equal(markup({ applyUrl: "mailto:jobs@acme.test" }).directApply, true);
});

test("no markup for expired, cut-off or unplaced jobs", () => {
  assert.equal(markup({ isActive: false }), null);
  assert.equal(markup({ closingDate: new Date("2026-12-01") }), null);
  assert.equal(markup({ descriptionText: `${TEXT.trim()} You will also…` }), null);
  assert.equal(markup({ descriptionText: "Cleaner needed." }), null);
  assert.equal(markup({ countryCode: "ZZ", workMode: "remote" }), null);
  assert.ok(isCompleteDescription(TEXT));
});

test("markup only for jobs that come from the employer", () => {
  for (const source of ["company_site", "ashby", "lever"]) assert.ok(markup({ source }), source);
  for (const source of ["adzuna", "reed", "jooble", "workable", "remotive"]) assert.equal(markup({ source }), null, source);
  assert.ok(markup({ source: "user", isUserSubmitted: true }));
  assert.equal(markup({ postedDateKnown: false }), null);
});

test("markup leaves out what we don't know", () => {
  const m = markup();
  for (const key of ["employmentType", "baseSalary", "validThrough", "experienceRequirements"]) assert.ok(!(key in m), key);
  assert.ok(!("baseSalary" in markup({ salaryMin: 12, salaryMax: 14, salaryCurrency: "GBP", salaryPeriod: null })));
  assert.equal(markup({ jobType: "part_time" }).employmentType, "PART_TIME");
});

test("pay, place and remote match the page", () => {
  const pay = { salaryCurrency: "GBP", salaryPeriod: "hourly" as const };
  assert.deepEqual(markup({ salaryMin: 12.5, salaryMax: 12.5, ...pay }).baseSalary.value, { "@type": "QuantitativeValue", value: 12.5, unitText: "HOUR" });
  assert.deepEqual(markup({ salaryMin: 12, salaryMax: 14, ...pay }).baseSalary.value, { "@type": "QuantitativeValue", minValue: 12, maxValue: 14, unitText: "HOUR" });
  assert.equal(markup().jobLocation.address.addressCountry, "GB");
  const remote = markup({ workMode: "remote" });
  assert.equal(remote.jobLocationType, "TELECOMMUTE");
  assert.equal(remote.applicantLocationRequirements.name, "United Kingdom");
});

test("a job title cannot break out of the script tag", () => {
  assert.ok(!jsonLd({ title: "</script><script>alert(1)</script>" }).includes("<"));
});

// Titles and phrases from live adverts.
test("job type comes from the advert's own words", () => {
  assert.equal(statedJobType("Part Time Housekeeper", ""), "part_time");
  assert.equal(statedJobType("Account Executive (12 Month Fixed-Term Contract)", ""), "contract");
  assert.equal(statedJobType("Payroll Coordinator", "Location: Edinburgh Job Type: Full-Time, Permanent"), "full_time");
  assert.equal(statedJobType("Tutors", "Contract Type: Part-Time, 3 Hours per Day"), "part_time");
  assert.equal(statedJobType("Account Executive", "This is a full time role in our London office"), "full_time");
});

test("job type stays unknown when the advert doesn't say", () => {
  assert.equal(statedJobType("Cleaner", "4 hours a week, permanent."), null);
  assert.equal(statedJobType("Program Manager", "converting interns to full-time roles or processing"), null);
  assert.equal(statedJobType("Contracts Manager", ""), null);
  assert.equal(statedJobType("Contract Manager", ""), null);
  assert.equal(statedJobType("Nurse", "Hours: full-time. Hours: part-time"), null);
});

test("codes that aren't countries are not countries", () => {
  for (const text of ["na", "NA", "N/A", "SF", "DD", "in", "gm"]) assert.equal(resolveCountry(text), null, text);
  assert.equal(resolveCountry("Namibia"), "NA");
  assert.equal(resolveCountry("The Netherlands"), "NL");
  assert.equal(resolveCountry("GB"), "GB");
  assert.equal(resolveCountry("Indonesia"), "ID");
});

test("real locations from live adverts parse correctly", () => {
  const is = (raw: string, want: object) => {
    const p = parseLocation(raw) as any;
    for (const [k, v] of Object.entries(want)) assert.equal(p[k], v, `${raw} ${k}`);
  };
  is("Santa Clara, CA", { city: "Santa Clara", usState: "CA", countryCode: null });
  is("Toronto, ON", { city: "Toronto", countryCode: "CA" });
  is("Colorado", { city: null, usState: "CO" });
  is("Colombia, Remote", { city: null, countryCode: "CO", isRemote: true });
  is("New York", { city: "New York City", countryCode: null });
  is("Bangalore - EC", { city: "Bengaluru", countryCode: null });
  is("London - UK", { city: "London", countryCode: "GB" });
  is("US-San Francisco", { city: "San Francisco", countryCode: "US" });
  is("Remote India", { city: null, countryCode: "IN", isRemote: true });
  is("Remote in the US", { city: null, countryCode: "US" });
  is("Singapore, Singapore", { city: "Singapore", countryCode: "SG" });
  is("Remote - Canada: Select locations", { countryCode: "CA" });
  assert.deepEqual(splitLocations("Dublin OR Paris"), ["Dublin", "Paris"]);
  assert.deepEqual(splitLocations("New York, NY • United States"), ["New York, NY", "United States"]);
});

test("Cloudflare's office is used when its location only says Hybrid", () => {
  assert.equal(pickLocation("Hybrid", [{ name: "Austin, TX" }, { name: "New York, NY" }]), "Austin, TX; New York, NY");
  assert.equal(pickLocation("Hybrid; In-Office", [{ name: "London, United Kingdom" }]), "London, United Kingdom");
  assert.equal(pickLocation("Distributed", []), "Distributed");
  assert.equal(pickLocation("Berlin", [{ name: "Munich" }]), "Berlin");
});
