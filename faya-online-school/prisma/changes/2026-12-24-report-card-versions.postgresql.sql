-- Fix task 5 (PostgreSQL variant): report card versions. See the .sqlite
-- file in this folder for the command and rationale.
CREATE TABLE "ReportCardVersion" (
    "id" TEXT NOT NULL,
    "cardId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "totalScore" DOUBLE PRECISION,
    "average" DOUBLE PRECISION,
    "rank" INTEGER,
    "comment" TEXT,
    "publishedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReportCardVersion_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ReportCardVersion_cardId_version_key" ON "ReportCardVersion"("cardId", "version");
CREATE INDEX "ReportCardVersion_cardId_idx" ON "ReportCardVersion"("cardId");
ALTER TABLE "ReportCardVersion" ADD CONSTRAINT "ReportCardVersion_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "ReportCard"("id") ON DELETE CASCADE ON UPDATE CASCADE;
