import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyVisaSentence, detectVisaSponsorshipDetail, findUnclearVisaSentences, restrictedRole, visaColumns } from "../lib/classify/visa";
import { highlightEvidence } from "../lib/classify/visa-highlight";
import { countryBadge, restrictedLabel, showLicence, storedOfferLabel } from "../lib/classify/visa-labels";
import { computeVisaPathways } from "../lib/classify/visa-pathways";
import type { Job } from "../lib/generated/prisma/client";

const claim = (text: string) => detectVisaSponsorshipDetail(text).claim;
const job = (o: Partial<Job> = {}) =>
  ({
    title: "Engineer", descriptionText: "Build things.", jobType: "full_time", countryCode: "GB",
    salaryMin: null, salaryMax: null, salaryCurrency: null, salaryPeriod: null,
    employerLicensedSponsor: true, sponsorMatchConfidence: "high", sponsorRoutes: ["Skilled Worker"], ...o,
  }) as Job;

// Sentences below are copied from live adverts unless marked otherwise.
test("offers", () => {
  for (const s of [
    "✅ We can sponsor visas",
    "We can sponsor your visa.",
    "✅ Visa sponsorship & relocation available",
    "We are able to provide visa sponsorship and support with visa applications for this role.",
    "Certificate of sponsorship available", // made up
  ]) assert.equal(claim(s), "offered", s);
});

test("refusals", () => {
  for (const s of [
    "Unfortunately, we are unable to provide visa sponsorship or support visa applications for this role.",
    "To the attention of candidates (Mexico City): Visa sponsorship is NOT provided for this position.",
    "Relocation assistance or visa sponsorship will not be provided for this role.",
    "Veeva Systems does not anticipate providing sponsorship for employment visa status (e.g., H-1B, OPT) for this employment position.",
    "Please note we cannot sponsor visas for this role",
    "**We cannot support sponsorship or relocation to the UK for this role**",
    "NO VISA and NO RELOCATION SUPPORT",
    "Visa Sponsorship Available: No",
    "No sponsorship.", // plan
  ]) assert.equal(claim(s), "refused", s);
});

test("right to work required", () => {
  assert.equal(claim("You must have the right to work in the UK."), "rightToWork");
  assert.equal(claim("Right to work in the UK is required."), "rightToWork");
  assert.equal(claim("You must provide proof of your right to work before you start."), "unknown");
});

test("offered for some roles only", () => {
  assert.equal(claim("Visa sponsorship: We do sponsor visas! However, we aren't able to successfully sponsor visas for every role and every candidate."), "conditional");
  assert.equal(claim("We can sponsor visas for the UK (not Spain)"), "conditional");
  assert.equal(claim("Visa sponsorship may be available."), "conditional");
});

test("negative wording wins over an offer elsewhere", () => {
  assert.equal(claim("We can sponsor visas. We cannot sponsor visas for this role."), "refused");
  assert.equal(claim("Visa sponsorship is available. You must have the right to work in the UK."), "rightToWork");
});

test("things that are not about work visas", () => {
  for (const s of [
    "You will play a front-line part in our Tier 2 support team.",
    "Relocation assistance will not be provided for this role.",
    "You may be eligible for relocation assistance.",
    "A team player who will sponsor or lead programmes that inspire the organisation.",
    "Able to access items under export laws without sponsorship for an export license.",
    "We will sponsor you for relocation if you need to move for this role.",
    "Partners such as Visa, Mastercard, and American Express.",
    "We sponsor your ACCA qualification.", // made up
  ]) assert.equal(claim(s), "unknown", s);
  assert.equal(classifyVisaSentence("Do you require visa sponsorship?"), "unknown");
});

test("every label carries the advert's own sentence", () => {
  const text = "About us.\nWe can sponsor visas.\nApply now.";
  assert.deepEqual(visaColumns(text), { visaSponsorship: true, visaConditional: false, visaEvidence: "We can sponsor visas." });
  assert.deepEqual(visaColumns("Nothing here."), { visaSponsorship: null, visaConditional: false, visaEvidence: null });
});

test("sweep lists wording the rules can't read, not labelled adverts", () => {
  assert.deepEqual(findUnclearVisaSentences("Hello there. Subject to having the right to work in the country of choice."), ["Subject to having the right to work in the country of choice."]);
  assert.deepEqual(findUnclearVisaSentences("We can sponsor visas."), []);
});

test("security-cleared and contract roles", () => {
  const devops = job({ title: "DevOps Engineer - Security Cleared", salaryPeriod: "daily" });
  assert.equal(restrictedRole(devops), "clearance");
  assert.equal(restrictedLabel(devops, "unknown"), "Security clearance: sponsorship not mentioned");
  assert.equal(countryBadge(devops, "unknown"), null);
  assert.equal(showLicence(devops, "unknown"), false);
  // The advert's own offer still counts.
  assert.equal(restrictedLabel(devops, "offered"), null);
  assert.equal(restrictedRole(job({ title: "Contract Manager" })), null);
  assert.equal(restrictedRole(job({ title: "Java Developer - Contract" })), "contract");
});

test("licence and country badges never contradict the advert", () => {
  assert.equal(countryBadge(job(), "unknown")?.name, "Skilled Worker");
  assert.equal(countryBadge(job(), "refused"), null);
  assert.equal(showLicence(job(), "rightToWork"), false);
  assert.equal(countryBadge(job({ sponsorMatchConfidence: "low" }), "unknown"), null);
  assert.equal(countryBadge(job({ salaryMin: 25000, salaryMax: 25000, salaryCurrency: "GBP", salaryPeriod: "yearly" }), "unknown"), null);
  // Needs no sponsor, so it stays as country information.
  assert.equal(countryBadge(job({ countryCode: "AU" }), "refused")?.name, "Skilled Independent 189");
});

test("unknown pay does not count as a flexible visa", () => {
  const ae = { countryCode: "AE", salaryMin: null, salaryMax: null, salaryCurrency: null, salaryPeriod: null };
  assert.equal(computeVisaPathways(ae).flexible_visa, false);
  assert.equal(computeVisaPathways({ ...ae, salaryMin: 40000, salaryCurrency: "AED", salaryPeriod: "monthly" }).flexible_visa, true);
});

test("highlighting", () => {
  const mark = (html: string, text: string) => highlightEvidence(html, detectVisaSponsorshipDetail(text));
  assert.equal(
    mark("<p>Hi.</p><p>We can sponsor visas.</p>", "Hi.\nWe can sponsor visas."),
    '<p>Hi.</p><p><mark data-visa="offered">We can sponsor visas.</mark></p>',
  );
  assert.equal(
    mark("<p>We can <b>sponsor</b> visas &amp; help.</p>", "We can sponsor visas & help."),
    '<p><mark data-visa="offered">We can</mark> <b><mark data-visa="offered">sponsor</mark></b> <mark data-visa="offered">visas &amp; help.</mark></p>',
  );
  assert.equal(mark("<p>Nothing</p>", "Nothing"), "<p>Nothing</p>");
});

test("highlight colours are readable in light and dark mode", async () => {
  const css = await import("node:fs").then((fs) => fs.readFileSync("app/globals.css", "utf8"));
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const rules = [...css.matchAll(/mark\[data-visa="\w+"\] \{\s*background: (#\w{6});\s*color: (#\w{6});/g)];
  assert.equal(rules.length, 6);
  for (const [, bg, fg] of rules) {
    const [hi, lo] = [lum(bg), lum(fg)].sort((a, b) => b - a);
    assert.ok((hi + 0.05) / (lo + 0.05) >= 7, `${bg} on ${fg}`);
  }
});

test("lists claim an offer only with the advert's own sentence", () => {
  const cols = { visaSponsorship: true, visaConditional: false, visaEvidence: "We offer visa sponsorship." };
  assert.equal(storedOfferLabel(cols), "Visa sponsorship offered");
  assert.equal(storedOfferLabel({ ...cols, visaEvidence: null }), null);
  assert.equal(storedOfferLabel({ ...cols, visaSponsorship: null, visaConditional: true }), "Visa sponsorship for some roles");
  assert.equal(storedOfferLabel({ ...cols, visaSponsorship: false }), null);
});
