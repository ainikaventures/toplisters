import { test } from "node:test";
import assert from "node:assert/strict";
import { jobCountry, locationLabel } from "../lib/format";
import { normalizeJobPosting } from "../lib/sources/jsonld/normalize";
import { cleanHtml, htmlToPlainText, readable } from "../lib/sources/utils";

test("an advert with escaped tags shows as normal text", () => {
  // From a live Sopra Steria advert (1 January 2027).
  const raw = '&lt;p&gt;&lt;span style="font-family: Tahoma;"&gt;Are you passionate about AWS?&lt;/span&gt;&lt;br&gt;&lt;/p&gt;';
  assert.equal(cleanHtml(raw), "<p>Are you passionate about AWS?<br /></p>");
  assert.equal(htmlToPlainText(raw), "Are you passionate about AWS?");
  assert.equal(cleanHtml(raw.replace(/&/g, "&amp;")), cleanHtml(raw)); // escaped twice
});

test("un-escaping never lets a script through, and leaves ordinary text alone", () => {
  assert.ok(!/script|alert|onerror/.test(cleanHtml("&lt;p&gt;Hi&lt;/p&gt;&lt;script&gt;alert(1)&lt;/script&gt;")));
  assert.ok(!/onerror|javascript/.test(cleanHtml('&lt;img src=x onerror=alert(1)&gt;&lt;a href="javascript:alert(1)"&gt;x&lt;/a&gt;')));
  assert.equal(cleanHtml("<p>Pay &lt; £40k &amp; bonus</p>"), "<p>Pay &lt; £40k &amp; bonus</p>");
});

test("a job is worldwide only when the advert says so", () => {
  const at = (locationText: string, countryCode = "ZZ") => jobCountry({ countryCode, locationText });
  for (const t of ["Worldwide", "Remote — Worldwide", "Remote - Anywhere", "Anywhere in the World"]) assert.equal(at(t), "Worldwide", t);
  for (const t of ["Remote", "Anywhere, XYZ", "Distributed", "Remote, EMEA"]) assert.equal(at(t), "Country not stated", t);
  assert.equal(at("Leeds", "GB"), "United Kingdom");
  assert.equal(locationLabel({ city: "Leeds", countryCode: "GB", locationText: "Leeds" }), "Leeds, United Kingdom");
});

test("three-letter country codes are read", () => {
  const where = (address: object, extra = {}) =>
    normalizeJobPosting(
      { "@type": "JobPosting", title: "Engineer", description: "Build things. ".repeat(20), datePosted: "2026-12-15", hiringOrganization: { name: "Acme" }, jobLocation: { address }, ...extra },
      "https://acme.test/1",
      { name: "x", displayName: "", attribution: "", homeUrl: "https://acme.test", sitemapUrls: [], detailUrlPattern: /./ },
    )?.locationText;
  assert.equal(where({ addressLocality: "Anywhere", addressCountry: "GBR" }), "Anywhere, GB");
  assert.equal(where({ addressLocality: "Paris", addressCountry: "FRA" }), "Paris, FR");
});

test("old adverts saved with escaped tags are cleaned when shown", () => {
  const old = { id: "1", descriptionHtml: "&lt;p&gt;&lt;strong&gt;What will you be doing?&lt;/strong&gt;&lt;/p&gt;", descriptionText: "<p><strong>What will you be doing?</strong></p>" };
  assert.deepEqual(readable(old), { id: "1", descriptionHtml: "<p><strong>What will you be doing?</strong></p>", descriptionText: "What will you be doing?" });
  const fine = { descriptionHtml: "<p>Pay &lt; £40k</p>", descriptionText: "Pay < £40k" };
  assert.equal(readable(fine), fine);
});
