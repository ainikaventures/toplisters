-- Evidence for visa labels (lib/classify/visa.ts). Additive only.
ALTER TABLE "jobs"
  ADD COLUMN "visa_conditional" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "visa_evidence" TEXT;

-- "Report wrong visa information". Holds no personal data.
CREATE TABLE "visa_reports" (
    "id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "details" TEXT,
    "shown_claim" TEXT NOT NULL,
    "resolved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "visa_reports_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "visa_reports_resolved_at_created_at_idx" ON "visa_reports"("resolved_at", "created_at");
CREATE INDEX "visa_reports_job_id_idx" ON "visa_reports"("job_id");
ALTER TABLE "visa_reports" ADD CONSTRAINT "visa_reports_job_id_fkey"
  FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
