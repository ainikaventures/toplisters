-- Imports rewrite many rows. By default Postgres tidies up only after a fifth of
-- the table (300,000 jobs) has changed, and the filter counts slow down until then.
ALTER TABLE "jobs" SET (autovacuum_vacuum_scale_factor = 0.02, autovacuum_analyze_scale_factor = 0.02);
