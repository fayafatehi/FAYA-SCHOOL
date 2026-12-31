-- PostgreSQL. K4 (plan v3): absence messages.
-- Adds the AbsenceNotice table (one row per child+guardian+school day+kind+
-- channel — the unique key is the dedupe). Nothing existing is touched.
--
-- Run once on a database that already exists, after a backup:
--   npx prisma db execute --file prisma/changes/2026-12-31-absence-notices.postgresql.sql --schema prisma/schema.prisma
-- A new database gets the table from `npx prisma db push`.
-- No role script is needed (no new role or permission).

CREATE TABLE "AbsenceNotice" (
    "id"             TEXT NOT NULL,
    "schoolId"       TEXT NOT NULL,
    "studentId"      TEXT,
    "guardianId"     TEXT NOT NULL,
    "guardianUserId" TEXT,
    "date"           TIMESTAMP(3) NOT NULL,
    "kind"           TEXT NOT NULL,
    "channel"        TEXT NOT NULL,
    "status"         TEXT NOT NULL DEFAULT 'PENDING',
    "error"          TEXT,
    "sentAt"         TIMESTAMP(3),
    "claimedAt"      TIMESTAMP(3),
    "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AbsenceNotice_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AbsenceNotice_studentId_guardianId_date_kind_channel_key" ON "AbsenceNotice"("studentId", "guardianId", "date", "kind", "channel");
CREATE INDEX "AbsenceNotice_status_idx" ON "AbsenceNotice"("status");
CREATE INDEX "AbsenceNotice_schoolId_date_idx" ON "AbsenceNotice"("schoolId", "date");

ALTER TABLE "AbsenceNotice" ADD CONSTRAINT "AbsenceNotice_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE SET NULL ON UPDATE CASCADE;
