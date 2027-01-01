-- T3: the import screen. ImportJob remembers WHAT was imported and HOW MUCH
-- (never names, never file content); ImportItem remembers each record the
-- import made — model, record id, and a hash of the stored fields for T5.
-- No backfill: nothing was imported before this change.
--
-- Run once on a database that already exists:
--   npx prisma db execute --file prisma/changes/2027-01-02-import-jobs.postgresql.sql --schema prisma/schema.prisma
-- A new database gets the tables from `npx prisma db push`. The statements
-- below are what Prisma itself writes.
CREATE TABLE "ImportJob" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "importNo" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "counts" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DONE',
    "reason" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ImportJob_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ImportItem" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "recordId" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    CONSTRAINT "ImportItem_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ImportJob_importNo_key" ON "ImportJob"("importNo");
CREATE INDEX "ImportJob_schoolId_idx" ON "ImportJob"("schoolId");
CREATE INDEX "ImportJob_kind_idx" ON "ImportJob"("kind");
CREATE INDEX "ImportItem_jobId_idx" ON "ImportItem"("jobId");
CREATE INDEX "ImportItem_model_recordId_idx" ON "ImportItem"("model", "recordId");
ALTER TABLE "ImportJob" ADD CONSTRAINT "ImportJob_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ImportItem" ADD CONSTRAINT "ImportItem_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "ImportJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
