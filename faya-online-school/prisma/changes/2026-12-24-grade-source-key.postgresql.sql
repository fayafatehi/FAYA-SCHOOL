-- Review finding R3 (PostgreSQL variant): see the .sqlite file in this folder
-- for the command and rationale. Run once with:
--   npx prisma db execute --file prisma/changes/2026-12-24-grade-source-key.postgresql.sql --schema prisma/schema.prisma

ALTER TABLE "GradeRecord" ADD COLUMN "sourceKey" TEXT;

-- Exam-fed rows: drop the older copy of each (exam, student) pair.
DELETE FROM "GradeRecord" g
USING "GradeRecord" g2
JOIN "ExamResult" er2 ON g2."note" = 'fed:exam:' || er2."id"
JOIN "ExamResult" er ON er."id" = substring(g."note" from 10)
WHERE g."note" LIKE 'fed:exam:%'
  AND er2."examId" = er."examId"
  AND g2."studentId" = g."studentId"
  AND (g2."createdAt" > g."createdAt"
       OR (g2."createdAt" = g."createdAt" AND g2."id" > g."id"));

-- Homework-fed rows: drop the older copy of each (assignment, student) pair.
DELETE FROM "GradeRecord" g
USING "GradeRecord" g2
JOIN "Submission" s2 ON g2."note" = 'fed:submission:' || s2."id"
JOIN "Submission" s ON s."id" = substring(g."note" from 16)
WHERE g."note" LIKE 'fed:submission:%'
  AND s2."assignmentId" = s."assignmentId"
  AND g2."studentId" = g."studentId"
  AND (g2."createdAt" > g."createdAt"
       OR (g2."createdAt" = g."createdAt" AND g2."id" > g."id"));

-- Stamp the unique source key on the surviving rows.
UPDATE "GradeRecord"
SET "sourceKey" = (
  SELECT 'exam:' || er."examId" || ':' || "GradeRecord"."studentId"
  FROM "ExamResult" er
  WHERE er."id" = substring("GradeRecord"."note" from 10)
)
WHERE "note" LIKE 'fed:exam:%';

UPDATE "GradeRecord"
SET "sourceKey" = (
  SELECT 'submission:' || s."assignmentId" || ':' || "GradeRecord"."studentId"
  FROM "Submission" s
  WHERE s."id" = substring("GradeRecord"."note" from 16)
)
WHERE "note" LIKE 'fed:submission:%';

-- Clear the provenance note: its content belongs in sourceKey, and note is
-- visible to families.
UPDATE "GradeRecord" SET "note" = NULL WHERE "sourceKey" IS NOT NULL;

CREATE UNIQUE INDEX "GradeRecord_sourceKey_key" ON "GradeRecord"("sourceKey");
