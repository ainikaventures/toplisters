-- Where a company publishes its own jobs, and the countries where those replace
-- copies from aggregators. Adding a column with a fixed default is instant.
ALTER TABLE "companies" ADD COLUMN "jobs_feed" TEXT,
ADD COLUMN "jobs_checked_at" TIMESTAMP(3),
ADD COLUMN "own_jobs_in" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "jobs" ADD COLUMN "is_replaced" BOOLEAN NOT NULL DEFAULT false;
