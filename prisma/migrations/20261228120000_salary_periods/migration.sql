-- Verified salary periods (lib/salary.ts).
-- Additive only: no table rewrite, and the version of the app that is live
-- while this runs keeps using the old columns. salary_min / salary_max /
-- salary_currency / salary_period are frozen as the pre-fix values.
ALTER TYPE "SalaryPeriod" ADD VALUE IF NOT EXISTS 'weekly';

ALTER TABLE "jobs"
  ADD COLUMN "pay_min" DOUBLE PRECISION,
  ADD COLUMN "pay_max" DOUBLE PRECISION,
  ADD COLUMN "pay_currency" CHAR(3),
  ADD COLUMN "pay_period" "SalaryPeriod",
  ADD COLUMN "pay_period_source" TEXT,
  ADD COLUMN "pay_annual_usd_min" INTEGER,
  ADD COLUMN "pay_annual_usd_max" INTEGER;
