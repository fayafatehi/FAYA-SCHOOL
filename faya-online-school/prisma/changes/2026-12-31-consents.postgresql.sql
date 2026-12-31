-- PostgreSQL. K2 (plan v3): consents.
-- Adds the versioned ConsentText table and the append-only ConsentAnswer
-- table. Nothing existing is touched or dropped.
--
-- Run once on a database that already exists, after a backup:
--   npx prisma db execute --file prisma/changes/2026-12-31-consents.postgresql.sql --schema prisma/schema.prisma
-- A new database gets the tables from `npx prisma db push`.

CREATE TABLE "ConsentText" (
    "id"        TEXT NOT NULL,
    "schoolId"  TEXT NOT NULL,
    "kind"      TEXT NOT NULL,
    "version"   INTEGER NOT NULL,
    "textEn"    TEXT NOT NULL,
    "textAr"    TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsentText_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ConsentText_schoolId_kind_version_key" ON "ConsentText"("schoolId", "kind", "version");
CREATE INDEX "ConsentText_schoolId_kind_idx" ON "ConsentText"("schoolId", "kind");

CREATE TABLE "ConsentAnswer" (
    "id"             TEXT NOT NULL,
    "schoolId"       TEXT NOT NULL,
    "kind"           TEXT NOT NULL,
    "subjectKind"    TEXT NOT NULL,
    "studentId"      TEXT,
    "guardianId"     TEXT NOT NULL,
    "guardianUserId" TEXT,
    "value"          TEXT NOT NULL,
    "textVersion"    INTEGER NOT NULL,
    "channel"        TEXT NOT NULL DEFAULT 'PORTAL',
    "enteredById"    TEXT,
    "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsentAnswer_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ConsentAnswer_schoolId_kind_guardianId_idx" ON "ConsentAnswer"("schoolId", "kind", "guardianId");
CREATE INDEX "ConsentAnswer_studentId_idx" ON "ConsentAnswer"("studentId");;
