-- Only sets "last looked at" times back to empty; no company details change.
-- Sites checked before we recorded company numbers, or without a careers page:
-- look again now, not in 60 days.
UPDATE "companies" SET "website_checked_at" = NULL
WHERE "website" IS NOT NULL AND ("site_numbers" = '{}' OR "careers_url" IS NULL);
-- Careers pages the first importer couldn't read: try the new one.
UPDATE "companies" SET "jobs_checked_at" = NULL WHERE "jobs_feed" IS NULL;
