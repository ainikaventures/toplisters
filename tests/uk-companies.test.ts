import { test } from "node:test";
import assert from "node:assert/strict";
import { companyKey, isAgencyName } from "../lib/companies/names";
import { careersLinks, detectPlatform, guessDomains, isCompanySite, robotsAllows } from "../lib/companies/website";
import { COUNTIES, countyByCode } from "../lib/uk/counties";
import { industryBySlug, industryFromSic } from "../lib/companies/industries";
import { numbersOnSite, pickRegistered, searchableKeys } from "../lib/companies/registry-match";
import { displayName, isTheirSite, namesOf, priorityOf, shorterAddresses, sponsorCandidates } from "../lib/companies/candidate-rules";
import { cityJobsPath } from "../lib/locations";
import { hasPublicPage } from "../lib/jobs/visible";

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

test("registration numbers on a website", () => {
  assert.deepEqual(numbersOnSite("Registered in England and Wales. Company number 3412345"), ["03412345"]);
  assert.deepEqual(numbersOnSite("Company Registration No: SC 123456"), ["SC123456"]);
  assert.deepEqual(numbersOnSite("Call us on 01234567 today"), []);
});

const reg = (name: string, number: string, status = "Active") => ({ name, number, status, town: "EXETER", sic: [], accounts: "FULL" });
const near = () => true;
const employer = (name: string) => ({ name, companyNames: [name], siteNumbers: [] });

test("Companies House: an employer is confirmed only when it is clear which company it is", () => {
  const e = employer("Cavanna Homes");
  assert.equal(pickRegistered(e, [], [reg("CAVANNA HOMES LIMITED", "1")], near)?.number, "1");
  assert.equal(pickRegistered(e, [], [reg("CAVANNA HOMES LIMITED", "1"), reg("CAVANNA HOMES LLP", "2")], near), null);
  assert.equal(pickRegistered(e, [], [reg("CAVANNA HOMES LIMITED", "1"), reg("CAVANNA HOMES LLP", "2", "Liquidation")], near)?.number, "1");
  // Same name, but registered nowhere near where it hires: could be another firm.
  assert.equal(pickRegistered(employer("Oliver James"), [], [reg("OLIVER JAMES LTD", "5")], () => false), null);
  assert.equal(pickRegistered(employer("Oliver James Ltd"), [], [reg("OLIVER JAMES LTD", "5")], () => false)?.number, "5");
  // The number on its own site wins, unless it is plainly another firm's.
  assert.equal(pickRegistered(employer("ASDA"), [reg("ASDA STORES LIMITED", "3")], [], near)?.number, "3");
  assert.equal(pickRegistered(employer("ASDA"), [reg("PIXEL WEB DESIGN LTD", "4")], [], near), null);
});

test("a one-word name is not looked up unless it is a legal name", () => {
  assert.deepEqual(searchableKeys(employer("DRIVE")), []);
  assert.deepEqual(searchableKeys(employer("Tildenet Ltd")), ["tildenet"]);
  assert.deepEqual(searchableKeys(employer("Home Instead")), ["home instead"]);
});

test("industry from the official codes", () => {
  assert.equal(industryFromSic(["41202"])?.name, "Construction");
  assert.equal(industryFromSic(["70100", "47110"])?.name, "Retail"); // head office first
  assert.equal(industryFromSic(["99999"]), null);
  assert.equal(industryBySlug("social-care")?.name, "Social care");
});

test("closed jobs keep a page, except Adzuna's and unapproved posts", () => {
  const job = { isActive: false, isReplaced: false, moderationStatus: "approved", source: "reed" };
  assert.equal(hasPublicPage(job), true);
  assert.equal(hasPublicPage({ ...job, source: "adzuna" }), false);
  assert.equal(hasPublicPage({ ...job, source: "adzuna", isActive: true }), true);
  assert.equal(hasPublicPage({ ...job, moderationStatus: "pending" }), false);
});

test("sponsor register: only employers with licences for ordinary jobs wait to be checked", () => {
  const row = (name: string, route = "Skilled Worker") => ({ name, route, rating: "A" as const, town: "Leeds" });
  const found = sponsorCandidates([row("ACME CARE LTD"), row("Acme Care Limited", "Creative Worker"), row("St Mary Church", "Religious Worker"), row("Best Recruitment Ltd"), row("eFinancialCareers Ltd"), row("Foo Ltd T/A Bright Homes")]);
  assert.deepEqual(found.map((c) => [c.key, c.legalName, c.routes.length]), [["acme care", "ACME CARE LTD", 2], ["bright homes", "Foo Ltd", 1]]);
  assert.deepEqual(namesOf("Foo Ltd trading as Bar"), { legal: "Foo Ltd", trading: "Bar" });
});

test("sponsor register: who is checked first, and who is left alone", () => {
  const active = (accounts: string) => ({ status: "Active", accounts });
  const order = [priorityOf("A", active("FULL"), "social-care"), priorityOf("Leeds NHS Trust", null, null), priorityOf("A", active("GROUP"), "retail"), priorityOf("A", active("TOTAL EXEMPTION FULL"), "construction"), priorityOf("A", active("MICRO ENTITY"), "retail")];
  assert.deepEqual(order, [...order].sort((a, b) => b - a));
  assert.ok(order[4] >= 0);
  assert.equal(priorityOf("Unknown Ltd", null, null), -1);
  assert.equal(priorityOf("A", { status: "Liquidation", accounts: "FULL" }, null), -1);
  assert.equal(priorityOf("A", active("FULL"), "recruitment-and-staffing"), -1);
});

test("sponsor register: another company's website is refused, and names read well", () => {
  assert.equal(isTheirSite({ companyNumber: "01234567" }, "https://acme.co.uk", ["07654321"]), false);
  assert.equal(isTheirSite({ companyNumber: "01234567" }, "https://acme.co.uk", ["01234567"]), true);
  assert.equal(isTheirSite({ companyNumber: "01234567" }, "https://www.acme.ie", []), false);
  assert.deepEqual(shorterAddresses("Close Brothers Group plc"), ["closebrothers.co.uk", "closebrothers.com"]);
  assert.deepEqual(shorterAddresses("Acme Homes Ltd"), []);
  assert.equal(displayName("MCDONALD CARE LIMITED", ["Home | McDonald Care"]), "McDonald Care");
  assert.equal(displayName("SMITH AND SONS LTD", ["Smith & Sons - builders"]), "Smith & Sons");
  assert.equal(displayName("JCB HOUSE OF CARE LTD", []), "JCB House of Care");
});

test("a job's city links to that city's jobs only when we know both", () => {
  assert.equal(cityJobsPath("St Albans", "GB"), "/jobs/gb/st-albans");
  assert.equal(cityJobsPath(null, "GB"), null);
  assert.equal(cityJobsPath("London", "ZZ"), null);
});
