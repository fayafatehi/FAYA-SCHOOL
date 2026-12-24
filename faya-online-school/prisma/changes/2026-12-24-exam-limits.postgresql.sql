-- PostgreSQL. Adds Exam.closesAt and Exam.maxAttempts. Every exam, attempt and answer
-- is kept. Exams made before this allow one attempt and have no closing time
-- until staff set one.
--
-- Run once on a database that already exists:
--   npx prisma db execute --file prisma/changes/2026-12-24-exam-limits.postgresql.sql --schema prisma/schema.prisma
-- A new database gets the columns from `npx prisma db push`.
ALTER TABLE "Exam" ADD COLUMN "closesAt" TIMESTAMP(3);
ALTER TABLE "Exam" ADD COLUMN "maxAttempts" INTEGER NOT NULL DEFAULT 1;
