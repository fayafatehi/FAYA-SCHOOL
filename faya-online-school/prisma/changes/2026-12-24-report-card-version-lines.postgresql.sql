-- Review finding R2 (PostgreSQL variant): see the .sqlite file in this
-- folder for the command and rationale. Run once with:
--   npx prisma db execute --file prisma/changes/2026-12-24-report-card-version-lines.postgresql.sql --schema prisma/schema.prisma
ALTER TABLE "ReportCardVersion" ADD COLUMN "lines" TEXT;
