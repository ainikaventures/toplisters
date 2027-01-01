ALTER TABLE "companies" ADD COLUMN "site_numbers" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "company_number" TEXT,
ADD COLUMN "legal_name" TEXT,
ADD COLUMN "registered_status" TEXT,
ADD COLUMN "sic_codes" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "industry" TEXT,
ADD COLUMN "registry_checked_at" TIMESTAMP(3);
CREATE INDEX "companies_industry_idx" ON "companies"("industry");

-- Company pages and industry listings look jobs up by company name.
CREATE INDEX "jobs_company_name_idx" ON "jobs"("company_name");
