import { test } from "node:test";
import assert from "node:assert/strict";
import { annualUsd, findPayStatements, resolveSalary, type SalaryInput } from "../lib/salary";
import { normalizedSalaryUsd, salaryLabel, salaryRangeText } from "../lib/format";
import { ashbySalary, greenhouseSalary, leverSalary } from "../lib/sources/ats-salary";
import { reed } from "../lib/sources/reed";
import { adzuna } from "../lib/sources/adzuna";
import { JobJsonLd } from "../app/job/[id]/[slug]/_components/JobJsonLd";
import type { Job } from "../lib/generated/prisma/client";
import React from "react";

// tsx compiles the page component's JSX to React.createElement.
(globalThis as { React?: typeof React }).React = React;

const base: SalaryInput = {
  salaryMin: null, salaryMax: null, salaryCurrency: null, salaryPeriod: null,
  title: "Job", descriptionText: "", countryCode: "GB",
};
const gbp = (min: number, max: number, extra: Partial<SalaryInput> = {}) =>
  resolveSalary({ ...base, salaryMin: min, salaryMax: max, salaryCurrency: "GBP", ...extra });
const fromText = (descriptionText: string, countryCode = "GB") =>
  salaryLabel(resolveSalary({ ...base, descriptionText, countryCode }));

/** Page label, API values and Google markup for one resolved salary. */
function surfaces(s: ReturnType<typeof resolveSalary>) {
  const job = {
    ...s, id: "1", source: "reed", title: "x", companyName: "x", jobType: "contract",
    postedDate: new Date(), descriptionHtml: "x", descriptionText: "x", skills: [],
    workMode: "onsite", countryCode: "GB",
  } as unknown as Job;
  const html = JobJsonLd({ job, siteUrl: "https://example.com" })!.props.dangerouslySetInnerHTML.__html;
  return { page: salaryLabel(s), api: salaryRangeText(s), markup: JSON.parse(html).baseSalary };
}

test("Cleaner £13–£15 with no stated period shows nothing anywhere", () => {
  const s = gbp(13, 15, { title: "Cleaner", descriptionText: "Cleaner needed 4 hours per week." });
  assert.equal(s.salaryPeriod, null);
  assert.deepEqual(surfaces(s), { page: null, api: null, markup: undefined });
  assert.equal(normalizedSalaryUsd(s), null);
});

test("Cleaner £13–£15 is hourly when the advert says so, on every surface", () => {
  const s = gbp(13, 15, { title: "Cleaner", descriptionText: "Pay: £13 - £15 per hour." });
  const out = surfaces(s);
  assert.equal(out.page, "£13–£15 / hr");
  assert.equal(out.api, "£13 - £15 / hr");
  assert.equal(out.markup.value.unitText, "HOUR");
});

test("DevOps £700–£725 day rate", () => {
  const title = "DevOps Engineer - Security Cleared";
  assert.equal(gbp(700, 725, { title }).salaryPeriod, null);
  assert.equal(salaryLabel(gbp(700, 725, { title, descriptionText: "£700 - £725 per day, inside IR35" })), "£700–£725 / day");
  assert.equal(gbp(700, 725, { title, descriptionText: "Competitive day rate." }).salaryPeriod, "daily");
});

test("source period wins, but impossible results are rejected", () => {
  assert.equal(gbp(13, 15, { salaryPeriod: "hourly" }).salaryPeriodSource, "source");
  assert.equal(gbp(13, 15, { salaryPeriod: "yearly" }).salaryPeriod, null);
  assert.equal(gbp(700, 725, { salaryPeriod: "yearly" }).salaryPeriod, null);
  assert.equal(gbp(45000, 50000, { salaryPeriod: "hourly" }).salaryPeriod, null);
  assert.equal(gbp(45000, 50000, { salaryPeriod: "yearly" }).salaryPeriod, "yearly");
  assert.equal(gbp(2500, 3000, { salaryPeriod: "monthly" }).salaryPeriod, "monthly");
});

test("limits depend on currency", () => {
  const inr = { ...base, salaryMin: 100, salaryMax: 150, salaryCurrency: "INR", salaryPeriod: "hourly" as const };
  assert.equal(resolveSalary(inr).salaryPeriod, "hourly");
  assert.equal(resolveSalary({ ...inr, salaryCurrency: "KRW" }).salaryPeriod, null);
  // Adzuna Poland, previously shown as yearly.
  assert.equal(resolveSalary({ ...inr, salaryMin: 384, salaryMax: 432, salaryCurrency: "PLN", salaryPeriod: "yearly" }).salaryPeriod, null);
});

test("reads pay the recruiter wrote in the advert", () => {
  assert.equal(fromText("Salary: £30,000 - £35,000 per annum plus bonus"), "£30k–£35k / yr");
  assert.equal(fromText("Pay £13.62 p/h"), "£13.62 / hr");
  assert.equal(fromText("£13.50/hr weekly pay"), "£13.50 / hr");
  assert.equal(fromText("£52-£65k per year"), "£52k–£65k / yr");
  assert.equal(fromText("earn up to £450 per day"), "Up to £450 / day");
  assert.equal(fromText("€2.800 - €3.200 per month", "DE"), "€2,800–€3,200 / mo");
  assert.equal(fromText("Earn up to £40,000 per year"), "Up to £40k / yr");
  assert.equal(fromText("Wage of £600 per week"), "£600 / wk");
  assert.equal(fromText("Annual Salary: $222,800 - $290,000 USD Logistics"), "$223k–$290k / yr");
  assert.equal(fromText("Annual OTE Salary $65,450 - $84,700 CAD Total Rewards"), "CAD 65k–CAD 85k / yr");
});

test("Reed text has no £ sign: match the figure Reed sent", () => {
  const reedJob = (min: number, max: number, descriptionText: string) =>
    salaryLabel(gbp(min, max, { descriptionText }));
  assert.equal(reedJob(12.71, 12.71, "Location: Altrincham Pay: 12.71 per hour Hours: Monday"), "£12.71 / hr");
  assert.equal(reedJob(450, 500, "London-based 450 - 500 per day Outside IR35"), "£450–£500 / day");
  assert.equal(reedJob(24800, 29000, "Salary: 24,800.00 - 29,000.00 per annum"), "£25k–£29k / yr");
  assert.equal(reedJob(14, 14, "Part-Time School Receptionist | 14 per Hour | Bristol"), "£14 / hr");
  // The figure in the text isn't the one Reed sent.
  assert.equal(reedJob(15.33, 15.33, "Salary: From 25,179 per annum"), null);
  assert.equal(reedJob(40, 40, "Temporary, 21 hours per week"), null);
  // Without a source amount, a bare number is never read as pay.
  assert.equal(fromText("Handle 40 per day"), null);
});

test("ignores money and periods that are not the pay", () => {
  for (const text of [
    "annual bonus of £5,000 per year",
    "£500 per month car allowance",
    "businesses processing $20M–$50M in annual payment volume",
    "manage an annual budget of £250,000",
    "37.5 hours per week, 25 days holiday per annum",
    "Overtime paid at £20 per hour",
    "£30,000 - £35,000 depending on experience",
    "£5 million per year in savings",
    // Real advert (Ramp): a perk, not the pay.
    "Fertility HRA (up to £10,000 per year)",
    "Up to £10,000 per year",
    "Top 20% earn an annualized total compensation averaging ~£600k based on results",
    "£1,000 per year learning budget",
  ]) assert.equal(fromText(text), null, text);
});

test("two different pay statements are ambiguous", () => {
  assert.equal(fromText("London £50,000 per annum. Leeds £40,000 per annum."), null);
});

test("a bare $ needs a dollar country", () => {
  assert.equal(fromText("$30 per hour", "US"), "$30 / hr");
  assert.equal(fromText("$30 per hour", "GB"), null);
  assert.equal(findPayStatements("$30 per hour", "CA")[0].currency, "CAD");
});

test("annualised source figure gives way to the rate in the advert", () => {
  assert.equal(salaryLabel(gbp(36400, 60000, { descriptionText: "£17.50 - £25 per hour" })), "£17.50–£25 / hr");
  assert.equal(gbp(90000, 95000, { descriptionText: "£12 per hour" }).salaryPeriod, null);
});

test("yearly equivalents compare like with like", () => {
  assert.equal(annualUsd(20, "GBP", "hourly"), annualUsd(41600, "GBP", "yearly"));
  assert.equal(annualUsd(20, "GBP", null), null);
  assert.equal(annualUsd(20, "XXX", "hourly"), null);
});

test("employer hiring systems", () => {
  const ashby = ashbySalary([
    { compensationType: "EquityCashValue", interval: "1 YEAR", currencyCode: "GBP", minValue: null, maxValue: null },
    { compensationType: "Salary", interval: "1 YEAR", currencyCode: "GBP", minValue: 92000, maxValue: 126000 },
  ]);
  assert.deepEqual(ashby, { salaryMin: 92000, salaryMax: 126000, salaryCurrency: "GBP", salaryPeriod: "yearly" });
  assert.equal(ashbySalary([{ compensationType: "Salary", interval: "1 HOUR", currencyCode: "USD", minValue: 62.98, maxValue: 110.58 }]).salaryPeriod, "hourly");
  assert.equal(leverSalary({ min: 2800, max: 7000, currency: "EUR", interval: "per-month-salary" }).salaryPeriod, "monthly");
  assert.equal(leverSalary({ min: 1, max: 2, currency: "EUR", interval: "one-time" }).salaryPeriod, null);
  const gh = { min_cents: 22280000, max_cents: 29000000, currency_type: "USD", title: "Annual Salary:" };
  assert.deepEqual(greenhouseSalary([gh]), { salaryMin: 222800, salaryMax: 290000, salaryCurrency: "USD", salaryPeriod: "yearly" });
  assert.equal(greenhouseSalary([{ ...gh, title: "Pay range" }]).salaryPeriod, null);
  // Real placeholder range: "Annual Salary: $1 - $2".
  assert.equal(resolveSalary({ ...base, ...greenhouseSalary([{ ...gh, min_cents: 100, max_cents: 200 }]) }).salaryPeriod, null);
  assert.equal(greenhouseSalary([gh, gh]).salaryMin, null);
});

test("Reed and Adzuna adapters never state a period", () => {
  const [r] = reed.normalize({ results: [{ jobId: 1, jobTitle: "Cleaner", employerName: "MHR", minimumSalary: 13, maximumSalary: 15 }] });
  assert.equal(r.salaryPeriod, null);
  assert.equal(r.salaryMin, 13);
  const [a] = adzuna.normalize({ items: [{ country: "pl", item: { id: 1, title: "x", company: { display_name: "x" }, salary_min: 384, salary_max: 432, salary_is_predicted: "0" } }] });
  assert.equal(a.salaryPeriod, null);
});
