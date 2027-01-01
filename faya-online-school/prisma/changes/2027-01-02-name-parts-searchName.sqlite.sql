-- T1: Arabic name parts (Student, AdmissionApplication) and searchName on
-- the five people models. The parts start empty: an old student whose parts
-- are empty keeps the full Arabic name as it is. searchName starts empty —
-- old rows are filled by prisma/changes/2027-01-02-search-names.ts (run it
-- right after this file; until then old people cannot be found by search).
--
-- Run once on a database that already exists:
--   npx prisma db execute --file prisma/changes/2027-01-02-name-parts-searchName.sqlite.sql --schema prisma/schema.prisma
-- A new database gets the columns from `npx prisma db push`.
ALTER TABLE "Student" ADD COLUMN "firstNameAr" TEXT;
ALTER TABLE "Student" ADD COLUMN "fatherNameAr" TEXT;
ALTER TABLE "Student" ADD COLUMN "grandfatherNameAr" TEXT;
ALTER TABLE "Student" ADD COLUMN "familyNameAr" TEXT;
ALTER TABLE "Student" ADD COLUMN "searchName" TEXT NOT NULL DEFAULT '';
ALTER TABLE "AdmissionApplication" ADD COLUMN "firstNameAr" TEXT;
ALTER TABLE "AdmissionApplication" ADD COLUMN "fatherNameAr" TEXT;
ALTER TABLE "AdmissionApplication" ADD COLUMN "grandfatherNameAr" TEXT;
ALTER TABLE "AdmissionApplication" ADD COLUMN "familyNameAr" TEXT;
ALTER TABLE "AdmissionApplication" ADD COLUMN "searchName" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Guardian" ADD COLUMN "searchName" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Employee" ADD COLUMN "searchName" TEXT NOT NULL DEFAULT '';
ALTER TABLE "User" ADD COLUMN "searchName" TEXT NOT NULL DEFAULT '';
