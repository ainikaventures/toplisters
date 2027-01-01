ALTER TABLE "companies" ADD COLUMN "uk_employer" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "found_via" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "website" TEXT,
ADD COLUMN "careers_url" TEXT,
ADD COLUMN "hiring_platform" TEXT,
ADD COLUMN "website_checked_at" TIMESTAMP(3),
ADD COLUMN "licensed_sponsor" BOOLEAN,
ADD COLUMN "sponsor_routes" TEXT[] DEFAULT ARRAY[]::TEXT[];

CREATE INDEX "companies_uk_employer_job_count_idx" ON "companies"("uk_employer", "job_count" DESC);

CREATE TABLE "company_locations" (
    "company_id" TEXT NOT NULL,
    "county" TEXT NOT NULL,
    "town" TEXT NOT NULL,
    "nation" TEXT NOT NULL,
    "seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_locations_pkey" PRIMARY KEY ("company_id", "county", "town"),
    CONSTRAINT "company_locations_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "company_locations_county_idx" ON "company_locations"("county");
CREATE INDEX "company_locations_nation_idx" ON "company_locations"("nation");
