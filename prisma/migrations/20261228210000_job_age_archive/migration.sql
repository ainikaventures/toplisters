-- Existing rows keep a null first_seen_at, which means "same as created_at";
-- the default is set afterwards so only new rows get it.
ALTER TABLE "jobs" ADD COLUMN "first_seen_at" TIMESTAMP(3),
ADD COLUMN "archived_at" TIMESTAMP(3),
ADD COLUMN "archive_reason" TEXT,
ADD COLUMN "source_board" TEXT,
ADD COLUMN "missed_fetches" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "jobs" ALTER COLUMN "first_seen_at" SET DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX "jobs_source_source_board_idx" ON "jobs"("source", "source_board");
CREATE INDEX "jobs_archived_at_idx" ON "jobs"("archived_at");

CREATE TABLE "feed_health" (
    "source" TEXT NOT NULL,
    "ok_since" TIMESTAMP(3) NOT NULL,
    "last_ok_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "feed_health_pkey" PRIMARY KEY ("source")
);
