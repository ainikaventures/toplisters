-- Employers on an official list that we haven't found a careers page for yet.
-- Kept apart from "companies", which holds only what the site shows.
CREATE TABLE "employer_candidates" (
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "legal_name" TEXT NOT NULL,
    "town" TEXT,
    "routes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "company_number" TEXT,
    "registered_name" TEXT,
    "registered_status" TEXT,
    "sic_codes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "industry" TEXT,
    "priority" INTEGER,
    "website" TEXT,
    "outcome" TEXT,
    "website_checked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "employer_candidates_pkey" PRIMARY KEY ("key")
);
CREATE INDEX "employer_candidates_website_checked_at_priority_idx" ON "employer_candidates"("website_checked_at", "priority" DESC);

-- "Highest pay first" on job lists.
CREATE INDEX "jobs_pay_order_idx" ON "jobs"("is_active", "pay_annual_usd_max" DESC NULLS LAST, "posted_date" DESC, "id");
