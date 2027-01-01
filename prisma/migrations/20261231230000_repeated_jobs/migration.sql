-- Repeated adverts (lib/classify/repeats.ts). Additive; null = not grouped yet.
ALTER TABLE "jobs" ADD COLUMN "repeat_key" TEXT, ADD COLUMN "group_id" TEXT;
CREATE INDEX "jobs_repeat_key_idx" ON "jobs"("repeat_key");
CREATE INDEX "jobs_group_id_idx" ON "jobs"("group_id");
