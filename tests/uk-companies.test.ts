import { test } from "node:test";
import assert from "node:assert/strict";
import { companyKey, isAgencyName } from "../lib/companies/names";
import { careersLinks, detectPlatform, guessDomains, isCompanySite, robotsAllows } from "../lib/companies/website";
import { COUNTIES, countyByCode } from "../lib/uk/counties";

test("company names: only legal endings are dropped", () => {
  assert.equal(companyKey("Breedon Group plc"), companyKey("Breedon Group"));
  assert.equal(companyKey("Clear Rod Drainage Solutions Ltd"), "clear rod drainage solutions");
  assert.notEqual(companyKey("Phoenix Group"), companyKey("Phoenix Software Ltd"));
  assert.equal(companyKey("Sainsbury's"), companyKey("Sainsburys"));
  assert.equal(companyKey("Boots.com"), "boots");
  assert.equal(companyKey("\t IT Qualify Ltd T/A IT Certify"), "it certify");
  assert.equal(companyKey("Farmers' Union of Wales"), "farmers union of wales");
});

test("recruiters get no employer profile", () => {
  for (const n of ["Brook Street", "Hays Specialist Recruitment Limited", "ITOL Recruit", "Michael Page HR", "Hiring People", "Uber eats"])
    assert.equal(isAgencyName(n), true, n);
  for (const n of ["ASDA", "Home Instead", "East Lancashire Hospitals NHS Trust", "Clear Rod Drainage Solutions Ltd", "Research Hub"])
    assert.equal(isAgencyName(n), false, n);
});

test("counties cover all four nations", () => {
  const count = (n: string) => COUNTIES.filter((c) => c.nation === n).length;
  assert.deepEqual([count("england"), count("scotland"), count("wales"), count("northern-ireland")], [47, 32, 22, 11]);
  assert.equal(new Set(COUNTIES.map((c) => c.slug)).size, COUNTIES.length);
  assert.equal(countyByCode("ENG", "H3")?.name, "West Yorkshire"); // Leeds
  assert.equal(countyByCode("ENG", "C7")?.name, "West Midlands"); // Coventry
  assert.equal(countyByCode("SCT", "V3")?.name, "Highland"); // Inverness
  assert.equal(countyByCode("WLS", "Y8")?.name, "Powys");
  assert.equal(countyByCode("ENG", null), null);
});

const page = (html: string, url = "https://www.acme-homes.co.uk/") => ({ url, html: html + `<p>${"About our work and people. ".repeat(12)}</p>` });

test("a website is accepted only when it names the company", () => {
  assert.equal(isCompanySite(page("<title>Acme Homes | New builds</title>"), "Acme Homes Ltd"), true);
  assert.equal(isCompanySite(page("<title>Acme Kitchens</title>"), "Acme Homes Ltd"), false);
  assert.equal(isCompanySite(page("<title>Acme Homes</title>", "https://acmehomes.com/"), "Acme Homes"), false); // nothing says UK
  assert.equal(isCompanySite(page("<title>Acme Homes</title><p>Registered in England 123</p>", "https://acmehomes.com/"), "Acme Homes"), true);
  assert.equal(isCompanySite(page("<title>Acme Homes</title><p>This domain is for sale</p>"), "Acme Homes"), false);
});

test("parked addresses are refused", () => {
  assert.equal(isCompanySite(page("<title>bridgfords.uk</title><p>© Bridgfords Ltd</p>", "https://bridgfords.uk/"), "Bridgfords"), false);
  assert.equal(isCompanySite(page("<title>Alliston Care</title>", "https://www.allistoncare.org.uk/"), "Allistoncare"), true);
});

test("a one-word name needs more proof than a title", () => {
  assert.equal(isCompanySite(page("<title>Drive - cars and roads</title>", "https://drive.co.uk/"), "DRIVE"), false);
  assert.equal(isCompanySite(page("<title>Howdens</title><p>© 2026 Howdens. Registered in England</p>", "https://howdens.com/"), "Howdens"), true);
});

test("careers links and hiring systems", () => {
  const p = page(`<a href="/news">News</a><a href="/about/careers">Careers</a><a href="https://uk.linkedin.com/jobs">Jobs</a>`);
  assert.deepEqual(careersLinks(p), ["https://www.acme-homes.co.uk/about/careers"]);
  assert.deepEqual(detectPlatform("https://boards.greenhouse.io/embed/job_board/js?for=acme")?.board, { platform: "greenhouse", slug: "acme" });
  assert.deepEqual(detectPlatform("https://jobs.lever.co/acme/123")?.board, { platform: "lever", slug: "acme" });
  assert.deepEqual(detectPlatform("https://jobs.ashbyhq.com/Acme")?.board, { platform: "ashby", slug: "Acme" });
  assert.deepEqual(detectPlatform("https://acme.wd3.myworkdayjobs.com/en-GB/External")?.board, { platform: "workday", slug: "acme:wd3:External" });
  assert.equal(detectPlatform("https://acme.teamtailor.com/jobs")?.board, undefined);
  assert.equal(detectPlatform("https://acme.co.uk/jobs"), null);
});

test("addresses to try", () => {
  assert.deepEqual(guessDomains("Home Instead Ltd").slice(0, 2), ["homeinstead.co.uk", "home-instead.co.uk"]);
  assert.deepEqual(guessDomains("Dorset Police"), ["dorset.police.uk"]);
  assert.deepEqual(guessDomains("AO.com"), ["ao.com"]);
  assert.deepEqual(guessDomains("Powys County Council"), ["powys.gov.uk"]);
});

test("robots.txt is respected", () => {
  assert.equal(robotsAllows("User-agent: *\nDisallow: /", "/"), false);
  assert.equal(robotsAllows("User-agent: BadBot\nDisallow: /\n\nUser-agent: *\nDisallow: /admin", "/careers"), true);
  assert.equal(robotsAllows("User-agent: *\nDisallow: /careers\nAllow: /careers/jobs", "/careers/jobs"), true);
});
