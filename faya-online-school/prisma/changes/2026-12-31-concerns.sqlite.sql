-- SQLite. K1 (plan v3): concern reporting.
-- Adds the two School columns that name the welfare officer and the backup,
-- the ConcernReport table and its append-only ConcernNote table. Nothing
-- existing is touched or dropped; deleting a student keeps the report and
-- empties the student link.
--
-- Run once on a database that already exists:
--   npx prisma db execute --file prisma/changes/2026-12-31-concerns.sqlite.sql --schema prisma/schema.prisma
-- A new database gets the table from `npx prisma db push`.
-- After this file, run prisma/changes/2026-12-31-welfare-officer.ts (the
-- role and permission catalog rows).

ALTER TABLE "School" ADD COLUMN "welfareOfficerUserId" TEXT;
ALTER TABLE "School" ADD COLUMN "welfareBackupUserId" TEXT;

CREATE TABLE "ConcernReport" (
    "id"              TEXT NOT NULL PRIMARY KEY,
    "schoolId"        TEXT NOT NULL,
    "referenceNo"     INTEGER NOT NULL,
    "reporterUserId"  TEXT,
    "reporterRole"    TEXT NOT NULL,
    "aboutKind"       TEXT NOT NULL,
    "studentId"       TEXT,
    "aboutText"       TEXT,
    "aboutOfficer"    TEXT,
    "category"        TEXT NOT NULL,
    "body"            TEXT NOT NULL,
    "state"           TEXT NOT NULL DEFAULT 'RECEIVED',
    "firstOpenedAt"   DATETIME,
    "firstOpenedById" TEXT,
    "closeReason"     TEXT,
    "closedAt"        DATETIME,
    "createdAt"       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"       DATETIME NOT NULL,
    CONSTRAINT "ConcernReport_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ConcernReport_reporterUserId_fkey" FOREIGN KEY ("reporterUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ConcernReport_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ConcernReport_schoolId_referenceNo_key" ON "ConcernReport"("schoolId", "referenceNo");
CREATE INDEX "ConcernReport_schoolId_state_createdAt_idx" ON "ConcernReport"("schoolId", "state", "createdAt");
CREATE INDEX "ConcernReport_studentId_idx" ON "ConcernReport"("studentId");

CREATE TABLE "ConcernNote" (
    "id"         TEXT NOT NULL PRIMARY KEY,
    "reportId"   TEXT NOT NULL,
    "authorId"   TEXT NOT NULL,
    "authorName" TEXT NOT NULL,
    "body"       TEXT NOT NULL,
    "createdAt"  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ConcernNote_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "ConcernReport" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "ConcernNote_reportId_createdAt_idx" ON "ConcernNote"("reportId", "createdAt");
