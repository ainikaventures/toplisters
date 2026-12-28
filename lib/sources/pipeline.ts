import { prisma } from "@/lib/db";
import { geocode } from "@/lib/geocoding/lookup";
import { resolveCompanyLogo } from "@/lib/logos";
import { classifyCollar } from "@/lib/classify/collar";
import { classifyCategory } from "@/lib/classify/category";
import { resolveSalary } from "@/lib/salary";
import { statedJobType } from "@/lib/classify/job-type";
import { visaColumns } from "@/lib/classify/visa";
import { repeatColumns } from "@/lib/jobs/repeats";
import { computeDedupeHash } from "./utils";
import { sourceType } from "@/lib/api/sources";
import { recordFetch } from "@/lib/jobs/archive";
import { importState } from "@/lib/jobs/archive-rules";
import type { JobSource, NormalizedJob } from "./types";

const UNKNOWN_COUNTRY = "ZZ";

export interface RunStats {
  fetched: number;
  inserted: number;
  updated: number;
  crossSourceDupes: number;
  skippedNoLocation: number;
}

export interface RunOptions {
  limit?: number;
}

/**
 * Fetch → normalize → geocode → dedupe → upsert. Shared by:
 *  - `scripts/run-source.ts` (one-shot manual run)
 *  - `lib/jobs/aggregate.ts` (BullMQ scheduled worker)
 *
 * Cross-source dedupe is by `dedupe_hash`; an existing match (regardless of
 * source) bumps `lastSeenAt`; importState() decides if it may be live. Same-source idempotency is
 * handled by upserting on the (source, source_id) composite unique.
 */
export async function runAggregation(
  source: JobSource,
  options: RunOptions = {},
): Promise<RunStats> {
  const raw = await source.fetch();
  const normalized = source.normalize(raw);
  const slice = options.limit ? normalized.slice(0, options.limit) : normalized;

  const stats: RunStats = {
    fetched: slice.length,
    inserted: 0,
    updated: 0,
    crossSourceDupes: 0,
    skippedNoLocation: 0,
  };
  const now = new Date();

  for (const job of slice) {
    await processJob(source.name, job, now, stats);
  }

  // A limited run hasn't looked at every job, so it can't say what is missing.
  if (!options.limit) await recordFetch(source.name, normalized.length, source.boards?.(raw), now);

  return stats;
}

async function processJob(
  sourceName: string,
  job: NormalizedJob,
  now: Date,
  stats: RunStats,
): Promise<void> {
  let geo = await geocode(job.locationText);

  // No resolvable country. If the role is clearly remote/worldwide, keep it
  // (country ZZ, no coordinates) rather than dropping it — recovering a whole
  // class of remote jobs the pipeline used to discard. Truly unparseable
  // non-remote locations are still skipped as likely bad data.
  if (!geo) {
    const isRemote =
      job.workMode === "remote" ||
      /\b(remote|worldwide|anywhere|distributed|global)\b/i.test(job.locationText);
    if (!isRemote) {
      stats.skippedNoLocation++;
      return;
    }
    geo = { countryCode: null, region: null, city: null, lat: 0, lng: 0 };
  }

  // Logo fallback: if the source didn't ship a logo URL (RemoteOK no longer
  // does), use the company's domain when the source gave one, else look it
  // up by name via Logo.dev. Cached server-side, so each unique company
  // costs at most one search call per ~30 days (zero when the domain is known).
  const companyLogoUrl =
    job.companyLogoUrl ?? (await resolveCompanyLogo(job.companyName, job.companyDomain));

  // Re-classify collar type from title + category. Adapters that hardcode
  // "white" (RemoteOK, Arbeitnow, The Muse, etc.) keep their default for
  // ambiguous titles; mixed sources like Reed (which hint "unknown") get
  // promoted to "blue" / "white" when the title clearly matches.
  const collarType = classifyCollar({
    title: job.title,
    category: job.category,
    hint: job.collarType,
  });

  // Normalise the free-text source category onto our canonical taxonomy so
  // the analytics/category facets don't fragment into a big "Other" bucket.
  const category = classifyCategory({ title: job.title, category: job.category });

  // Salary: only shown when the source or the advert states the pay period.
  const salaryFor = (descriptionText: string) =>
    resolveSalary({ ...job, descriptionText, countryCode: geo.countryCode });

  const jobTypeFor = (text: string) =>
    job.jobType === "unknown" ? statedJobType(job.title, text) ?? "unknown" : job.jobType;

  const dedupeHash = computeDedupeHash(
    job.title,
    job.companyName,
    geo.countryCode ?? UNKNOWN_COUNTRY,
    geo.city,
  );

  const byHash = await prisma.job.findUnique({ where: { dedupeHash } });
  if (byHash) {
    if (byHash.source !== sourceName) stats.crossSourceDupes++;
    // Don't downgrade descriptions on re-fetch. Adzuna's enrichment pass
    // only fires on the N newest items per run, so a job enriched on
    // cycle T may not be enriched on T+1 — without this guard, the
    // longer description would be silently overwritten by the snippet.
    // Same 1.5× threshold the adapter uses to gate enrichment: if the
    // existing description is meaningfully longer, keep it. Same rule
    // protects companyDomain (Adzuna only resolves it via enrichment).
    const keepExistingDescription =
      byHash.descriptionHtml.length > job.descriptionHtml.length * 1.5;

    // Direct-source precedence: when the same job reaches us from both a
    // direct employer/ATS source and an aggregator (Adzuna/Reed/Jooble/…),
    // prefer the direct apply link — our medium over the wrapper.
    const incomingDirect = sourceType(sourceName) === "direct";
    const existingDirect = sourceType(byHash.source) === "direct";
    // aggregator → direct: adopt the direct source + its real apply link.
    const upgradeToDirect = incomingDirect && !existingDirect;
    // direct already owns it, an aggregator is re-reporting: keep the direct
    // source, apply link, and description — don't let the wrapper clobber them.
    const protectDirect = existingDirect && !incomingDirect;

    // An aggregator's old copy must not keep an employer's closed job alive.
    const boardDecides = protectDirect && byHash.board != null;
    const closingDate = protectDirect ? byHash.closingDate : job.closingDate ?? byHash.closingDate;
    const state = boardDecides ? {} : importState({ ...byHash, closingDate }, now);
    // Stays archived, or is still waiting for review: leave its content alone.
    if (!byHash.isActive && !("isActive" in state)) {
      if (!boardDecides) await prisma.job.update({ where: { id: byHash.id }, data: { lastSeenAt: now } });
      stats.updated++;
      return;
    }

    // Adopt the direct source's identity on an upgrade so it owns the row —
    // unless a row already holds (source, sourceId) (a rare hash-drift case),
    // which would collide on the unique constraint. Then keep the direct apply
    // link but leave the row's identity as-is.
    let adopt = upgradeToDirect;
    if (adopt) {
      const owner = await prisma.job.findUnique({
        where: { source_sourceId: { source: sourceName, sourceId: job.sourceId } },
        select: { id: true },
      });
      if (owner && owner.id !== byHash.id) adopt = false;
    }

    const descriptionText =
      protectDirect || keepExistingDescription ? byHash.descriptionText : job.descriptionText;
    // The employer's own pay wins over an aggregator's copy, and no other
    // source may blank out pay we already know.
    const salary = salaryFor(descriptionText);
    const keepExistingSalary =
      byHash.salaryPeriod != null &&
      (protectDirect || (byHash.source !== sourceName && salary.salaryPeriod == null));

    // Another source that doesn't know the type must not erase one that does.
    const incomingType = jobTypeFor(descriptionText);
    const jobType =
      protectDirect || (byHash.source !== sourceName && incomingType === "unknown") ? byHash.jobType : incomingType;
    const ownsRow = adopt || byHash.source === sourceName;
    const place = { countryCode: geo.countryCode ?? UNKNOWN_COUNTRY, city: geo.city, locationText: job.locationText };
    const repeats = await repeatColumns(
      {
        ...byHash,
        ...(keepExistingSalary ? {} : salary),
        ...place,
        title: job.title,
        companyName: job.companyName,
        jobType,
        descriptionText,
      },
      byHash,
    );

    await prisma.job.update({
      where: { id: byHash.id },
      data: {
        title: job.title,
        companyName: job.companyName,
        companyDomain: job.companyDomain ?? byHash.companyDomain,
        companyLogoUrl,
        locationText: job.locationText,
        applyUrl: protectDirect ? byHash.applyUrl : job.applyUrl,
        ...(adopt ? { source: sourceName, sourceId: job.sourceId } : {}),
        descriptionHtml:
          protectDirect || keepExistingDescription ? byHash.descriptionHtml : job.descriptionHtml,
        descriptionText,
        ...(keepExistingSalary ? {} : salary),
        skills: job.skills,
        benefits: job.benefits,
        jobType,
        collarType,
        category,
        // Same text we keep, so the evidence is always on the page.
        ...visaColumns(descriptionText),
        ...repeats,
        countryCode: geo.countryCode ?? UNKNOWN_COUNTRY,
        region: geo.region,
        city: geo.city,
        lat: geo.lat,
        lng: geo.lng,
        closingDate,
        ...(ownsRow ? { board: job.board ?? null } : {}),
        ...(boardDecides ? {} : { lastSeenAt: now, missedFetches: 0, ...state }),
      },
    });
    stats.updated++;
    return;
  }

  const salary = salaryFor(job.descriptionText);
  const jobType = jobTypeFor(job.descriptionText);
  const bySource = { source_sourceId: { source: sourceName, sourceId: job.sourceId } };
  const existing = await prisma.job.findUnique({
    where: bySource,
    select: {
      id: true, repeatKey: true, groupId: true, descriptionText: true, experienceLevel: true,
      isActive: true, moderationStatus: true, archiveReason: true, firstSeenAt: true, createdAt: true, closingDate: true,
    },
  });
  const closingDate = job.closingDate ?? existing?.closingDate;
  const state = existing ? importState({ ...existing, closingDate: closingDate ?? null }, now) : {};
  if (existing && !existing.isActive && !("isActive" in state)) {
    await prisma.job.update({ where: { id: existing.id }, data: { lastSeenAt: now } });
    stats.updated++;
    return;
  }
  const repeats = await repeatColumns(
    {
      ...job,
      ...salary,
      countryCode: geo.countryCode ?? UNKNOWN_COUNTRY,
      city: geo.city,
      jobType,
      // An update keeps the stored level.
      experienceLevel: existing?.experienceLevel ?? job.experienceLevel,
    },
    existing,
  );
  await prisma.job.upsert({
    where: bySource,
    create: {
      ...job,
      ...salary,
      jobType,
      collarType,
      category,
      ...visaColumns(job.descriptionText),
      ...repeats,
      companyLogoUrl,
      countryCode: geo.countryCode ?? UNKNOWN_COUNTRY,
      region: geo.region,
      city: geo.city,
      lat: geo.lat,
      lng: geo.lng,
      dedupeHash,
      lastSeenAt: now,
      isActive: true,
    },
    update: {
      title: job.title,
      companyName: job.companyName,
      companyDomain: job.companyDomain,
      companyLogoUrl,
      locationText: job.locationText,
      applyUrl: job.applyUrl,
      descriptionHtml: job.descriptionHtml,
      descriptionText: job.descriptionText,
      ...salary,
      skills: job.skills,
      benefits: job.benefits,
      jobType,
      collarType,
      category,
      ...visaColumns(job.descriptionText),
      ...repeats,
      countryCode: geo.countryCode ?? UNKNOWN_COUNTRY,
      region: geo.region,
      city: geo.city,
      lat: geo.lat,
      lng: geo.lng,
      dedupeHash,
      closingDate,
      board: job.board ?? null,
      lastSeenAt: now,
      missedFetches: 0,
      ...state,
    },
  });
  stats.inserted++;
}
