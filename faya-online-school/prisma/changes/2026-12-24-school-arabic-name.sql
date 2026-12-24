-- Changes فاية to فايا in the saved Arabic school name. Works on SQLite and
-- PostgreSQL, touches no other field, and is safe to run twice.
--
-- Run once on a database that already exists:
--   npx prisma db execute --file prisma/changes/2026-12-24-school-arabic-name.sql --schema prisma/schema.prisma
UPDATE "School" SET "nameAr" = REPLACE("nameAr", 'فاية', 'فايا') WHERE "nameAr" LIKE '%فاية%';
