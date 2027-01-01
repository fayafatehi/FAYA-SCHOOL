-- T2: the waiting list. AdmissionApplication.waitingSince orders the
-- applications that wait (قائمة الانتظار); it is set when the application
-- moves to WAITING and cleared when it moves out. No backfill: nothing was
-- waiting before this change.
--
-- Run once on a database that already exists:
--   npx prisma db execute --file prisma/changes/2027-01-02-waiting-list.postgresql.sql --schema prisma/schema.prisma
-- A new database gets the column from `npx prisma db push`. The statement
-- below is what Prisma itself writes.
ALTER TABLE "AdmissionApplication" ADD COLUMN "waitingSince" TIMESTAMP(3);
