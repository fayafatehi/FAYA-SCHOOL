-- Adds QuestionBank.practiceAllowed. Works on SQLite and PostgreSQL.
-- Existing questions keep all their data and start with practice turned off.
--
-- Run once on a database that already exists:
--   npx prisma db execute --file prisma/changes/2026-12-24-question-practice-allowed.sql --schema prisma/schema.prisma
-- A new database gets the column from `npx prisma db push`.
ALTER TABLE "QuestionBank" ADD COLUMN "practiceAllowed" BOOLEAN NOT NULL DEFAULT false;
