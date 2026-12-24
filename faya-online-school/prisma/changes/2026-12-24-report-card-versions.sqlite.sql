-- Fix task 5: report card versions. A published card is locked; corrections
-- are issued as a new version with a reason. Existing cards keep all their
-- data and simply start with no versions.
--
-- Run once on a database that already exists:
--   npx prisma db execute --file prisma/changes/2026-12-24-report-card-versions.sqlite.sql --schema prisma/schema.prisma
-- A new database gets the table from `npx prisma db push`.
CREATE TABLE "ReportCardVersion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "cardId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "totalScore" REAL,
    "average" REAL,
    "rank" INTEGER,
    "comment" TEXT,
    "publishedAt" DATETIME,
    "createdById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReportCardVersion_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "ReportCard" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ReportCardVersion_cardId_version_key" ON "ReportCardVersion"("cardId", "version");
CREATE INDEX "ReportCardVersion_cardId_idx" ON "ReportCardVersion"("cardId");
