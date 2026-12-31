-- False when the employer's page gives no posting date: "posted_date" is then
-- when we first saw the job. A fixed default makes this instant.
ALTER TABLE "jobs" ADD COLUMN "posted_date_known" BOOLEAN NOT NULL DEFAULT true;
