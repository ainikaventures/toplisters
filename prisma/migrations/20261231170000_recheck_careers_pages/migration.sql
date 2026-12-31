-- Companies whose careers page had no jobs we could read are looked at monthly.
-- The importer now reads more kinds of page, so put them back in the queue.
-- Only the date of our last look is cleared; no job or company detail changes.
UPDATE "companies" SET "jobs_checked_at" = NULL
WHERE "jobs_feed" IS NULL AND "careers_url" IS NOT NULL AND "jobs_checked_at" IS NOT NULL;
