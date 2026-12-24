-- Review finding R3: fed grade records get a unique sourceKey column instead
-- of a provenance note (families can read `note`). The feed stores
-- "exam:<examId>:<studentId>" and "submission:<assignmentId>:<studentId>".
--
-- This file converts rows the old feed wrote (note "fed:exam:<id>" /
-- "fed:submission:<id>"): the newest row per source keeps the key; older
-- copies made by the old race bug are removed, so the unique index applies
-- cleanly and the gradebook stops double-counting them. Grades entered by
-- hand (no fed: note) are never touched.
--
-- Run once on a database that already exists:
--   npx prisma db execute --file prisma/changes/2026-12-24-grade-source-key.sqlite.sql --schema prisma/schema.prisma
-- A new database gets the column from `npx prisma db push`.

ALTER TABLE "GradeRecord" ADD COLUMN "sourceKey" TEXT;

-- Exam-fed rows: drop the older copy of each (exam, student) pair.
DELETE FROM "GradeRecord"
WHERE "note" LIKE 'fed:exam:%'
  AND EXISTS (
    SELECT 1
    FROM "GradeRecord" g2
    JOIN "ExamResult" er2 ON g2."note" = 'fed:exam:' || er2."id"
    JOIN "ExamResult" er ON er."id" = substr("GradeRecord"."note", 10)
    WHERE er2."examId" = er."examId"
      AND g2."studentId" = "GradeRecord"."studentId"
      AND (g2."createdAt" > "GradeRecord"."createdAt"
           OR (g2."createdAt" = "GradeRecord"."createdAt" AND g2."id" > "GradeRecord"."id"))
  );

-- Homework-fed rows: drop the older copy of each (assignment, student) pair.
DELETE FROM "GradeRecord"
WHERE "note" LIKE 'fed:submission:%'
  AND EXISTS (
    SELECT 1
    FROM "GradeRecord" g2
    JOIN "Submission" s2 ON g2."note" = 'fed:submission:' || s2."id"
    JOIN "Submission" s ON s."id" = substr("GradeRecord"."note", 16)
    WHERE s2."assignmentId" = s."assignmentId"
      AND g2."studentId" = "GradeRecord"."studentId"
      AND (g2."createdAt" > "GradeRecord"."createdAt"
           OR (g2."createdAt" = "GradeRecord"."createdAt" AND g2."id" > "GradeRecord"."id"))
  );

-- Stamp the unique source key on the surviving rows.
UPDATE "GradeRecord"
SET "sourceKey" = (
  SELECT 'exam:' || er."examId" || ':' || "GradeRecord"."studentId"
  FROM "ExamResult" er
  WHERE er."id" = substr("GradeRecord"."note", 10)
)
WHERE "note" LIKE 'fed:exam:%';

UPDATE "GradeRecord"
SET "sourceKey" = (
  SELECT 'submission:' || s."assignmentId" || ':' || "GradeRecord"."studentId"
  FROM "Submission" s
  WHERE s."id" = substr("GradeRecord"."note", 16)
)
WHERE "note" LIKE 'fed:submission:%';

-- Clear the provenance note: its content belongs in sourceKey, and note is
-- visible to families.
UPDATE "GradeRecord" SET "note" = NULL WHERE "sourceKey" IS NOT NULL;

CREATE UNIQUE INDEX "GradeRecord_sourceKey_key" ON "GradeRecord"("sourceKey");
