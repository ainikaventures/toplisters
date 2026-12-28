import { test } from "node:test";
import assert from "node:assert/strict";
import { fingerprint, normalizeTitle, repeatKey, sameAdvert, type RepeatInput } from "../lib/classify/repeats";
import { titleScore, titleWords } from "../lib/classify/similar";
import { capPerCompany } from "../lib/jobs/listing";
import { dropRepeats } from "../lib/jobs/repeats";

// RAC text is copied from live adverts (28 December 2026).
const RAC_SWINDON =
  "Join the RAC as a Superflex Roadside Patrol and use your technical expertise to get members moving when they need us most. Earn over £14,000 more in base pay with Superflex than on our Core Patrol contract. That means a £50,669 base salary from the RAC, compared with £36,400 on our Core Patrol contract. You’ll still work an average 40-hour week, with Superflex offering higher guaranteed pay in return for being more flexible about when you work.";
const SAMSARA =
  "Who we are Samsara (NYSE: IOT) is the pioneer of the Connected Operations™ Cloud, which is a platform that enables organizations that depend on physical operations to harness Internet of Things (IoT) data to develop actionable insights and improve their operations.";

const job = (over: Partial<RepeatInput> = {}): RepeatInput => ({
  title: "Staff Software Engineer, Cloud Platform", companyName: "Samsara", countryCode: "GB", city: "Leeds",
  locationText: "Leeds, United Kingdom", jobType: "full_time", experienceLevel: "senior",
  salaryMin: null, salaryMax: null, salaryCurrency: null, salaryPeriod: null, descriptionText: SAMSARA, ...over,
});
const at = (city: string, over: Partial<RepeatInput> = {}) => job({ city, locationText: `${city}, United Kingdom`, ...over });
const same = (a: RepeatInput, b: RepeatInput) =>
  repeatKey(a) === repeatKey(b) && sameAdvert(fingerprint(a), fingerprint(b));

test("one job in five cities is one group", () => {
  for (const city of ["Bolton", "Bradford", "Manchester", "London"]) assert.ok(same(at("Leeds"), at(city)), city);
});

test("RAC's three names for one Swindon job are one group", () => {
  const rac = (title: string) => at("Swindon", { title, companyName: "RAC", descriptionText: RAC_SWINDON });
  assert.ok(same(rac("Superflex Roadside Mechanic"), rac("Superflex Roadside Technician")));
  assert.ok(same(rac("Superflex Roadside Mechanic"), rac("Superflex Roadside Patrol")));
});

test("the place name in a title or description does not split a group", () => {
  const care = (city: string) =>
    at(city, { title: `Care Assistant - ${city}`, descriptionText: `${SAMSARA} You will be based in ${city} and visit clients near ${city}.` });
  assert.equal(normalizeTitle(care("York")), "care assistant");
  assert.ok(same(care("York"), care("Leeds")));
});

test("different pay, contract, seniority, title, company or country stays separate", () => {
  const base = at("Leeds");
  const pay = { salaryMin: 60000, salaryMax: 70000, salaryCurrency: "GBP", salaryPeriod: "yearly" as const };
  assert.ok(!same(base, at("London", pay)));
  assert.ok(!same(base, at("London", { jobType: "contract" })));
  assert.ok(!same(base, at("London", { experienceLevel: "mid" })));
  assert.ok(!same(base, at("London", { title: "Senior Software Engineer, Cloud Platform" })));
  assert.ok(!same(base, at("London", { companyName: "Qureight Ltd" })));
  assert.ok(!same(base, at("Dublin", { countryCode: "IE" })));
  // Same opening text, different job: must never merge.
  assert.ok(!same(at("Leeds", { title: "Java Developer" }), at("Leeds", { title: "Python Developer" })));
});

test("pay, hours or contract that differ only in the text keep jobs apart", () => {
  const text = (extra: string) => at("Leeds", { descriptionText: `${SAMSARA} ${SAMSARA} ${SAMSARA} ${extra}` });
  assert.ok(!same(text("Salary £30,000."), text("Salary £35,000.")));
  assert.ok(!same(text("You work 16 hours."), text("You work 40 hours.")));
  assert.ok(!same(text("This is permanent."), text("This is fixed-term.")));
  assert.ok(same(text("Salary £30,000."), text("Salary £30,000.")));
});

test("adverts too short to compare stay separate", () => {
  assert.ok(!same(at("Leeds", { descriptionText: "Nurse needed." }), at("London", { descriptionText: "Nurse needed." })));
});

test("a company fills at most two cards while others are available", () => {
  const list = ["RAC", "RAC Ltd", "RAC", "Samsara", "Qureight"].map((companyName, id) => ({ id, companyName }));
  assert.deepEqual(capPerCompany(list, 2, 4).map((j) => j.id), [0, 1, 3, 4]);
  assert.deepEqual(capPerCompany(list, 2, 5).map((j) => j.id), [0, 1, 3, 4, 2]);
});

test("ungrouped adverts are never dropped as repeats", () => {
  const rows = [{ id: "a", groupId: "g" }, { id: "b", groupId: null }, { id: "c", groupId: "g" }, { id: "d", groupId: null }];
  assert.deepEqual(dropRepeats(rows).map((r) => r.id), ["a", "b", "d"]);
});

test("similar roles score on the work, not on seniority or filler", () => {
  const score = (a: string, b: string) => titleScore(titleWords(a), titleWords(b));
  assert.equal(score("Cleaner", "Senior Data Scientist"), 0);
  assert.equal(score("Cleaner", "Part Time Cleaner"), 1);
  assert.equal(score("Senior Accountant", "Senior Software Engineer"), 0);
  assert.ok(score("Staff Software Engineer, Cloud Platform", "Software Engineer") > score("Staff Software Engineer, Cloud Platform", "Sales Engineer"));
});
