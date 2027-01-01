-- M1: nobody is billed twice. Invoices remember the school year they bill.
-- Fee generation writes the year on every invoice it creates; a hand-written
-- invoice may carry it. Old invoices keep the column empty — such an invoice
-- counts for the year its issueDate falls in, the last day included.
--
-- This file also fills the year in on OLD generated invoices: their notes hold
-- "<year name> · <grade name>", so when exactly one academic year of the
-- school matches that name, the invoice gets its id. An invoice whose notes
-- match no year or more than one stays empty (it then counts by issueDate).
--
-- Run once on a database that already exists:
--   npx prisma db execute --file prisma/changes/2027-01-01-invoice-academic-year.postgresql.sql --schema prisma/schema.prisma
-- A new database gets the column, the index and the foreign key from
-- `npx prisma db push`. The statements below are what Prisma itself writes.
ALTER TABLE "Invoice" ADD COLUMN "academicYearId" TEXT;
CREATE INDEX "Invoice_academicYearId_idx" ON "Invoice"("academicYearId");
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_academicYearId_fkey" FOREIGN KEY ("academicYearId") REFERENCES "AcademicYear"("id") ON DELETE SET NULL ON UPDATE CASCADE;

UPDATE "Invoice" SET "academicYearId" = (
  SELECT CASE WHEN COUNT(DISTINCT y."id") = 1 THEN MIN(y."id") END
  FROM "AcademicYear" y JOIN "GradeLevel" g ON g."schoolId" = y."schoolId"
  WHERE y."schoolId" = "Invoice"."schoolId" AND "Invoice"."notes" = y."name" || ' · ' || g."name"
) WHERE "notes" IS NOT NULL;
