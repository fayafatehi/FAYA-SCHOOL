-- Review finding R2: report card versions must hold the FULL card — subject
-- lines with averages and letters too — so a published card never changes
-- when grades change later. This adds the `lines` column (JSON text) to the
-- existing ReportCardVersion table. Existing rows keep all their data and
-- simply start with empty lines; the first read or correction snapshots them.
--
-- Run once on a database that already has the ReportCardVersion table:
--   npx prisma db execute --file prisma/changes/2026-12-24-report-card-version-lines.sqlite.sql --schema prisma/schema.prisma
-- A new database gets the column from `npx prisma db push`.
ALTER TABLE "ReportCardVersion" ADD COLUMN "lines" TEXT;
