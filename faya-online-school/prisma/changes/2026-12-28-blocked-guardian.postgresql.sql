-- S2: the school can block a guardian from one child. Custody (SOLE / JOINT /
-- NONE) stays as it is, for information only — accessBlocked is the only
-- switch that changes what a guardian can see. Existing links keep all their
-- data and start unblocked (accessBlocked = false), so no family is locked
-- out by this change.
--
-- Run once on a database that already exists:
--   npx prisma db execute --file prisma/changes/2026-12-28-blocked-guardian.postgresql.sql --schema prisma/schema.prisma
-- A new database gets the columns from `npx prisma db push`.
ALTER TABLE "StudentGuardian" ADD COLUMN "accessBlocked" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "StudentGuardian" ADD COLUMN "blockedReason" TEXT;
ALTER TABLE "StudentGuardian" ADD COLUMN "blockedAt" TIMESTAMP(3);
ALTER TABLE "StudentGuardian" ADD COLUMN "blockedById" TEXT;

-- Prisma names this foreign key like db push does, so the database stays in
-- sync with prisma/schema.prisma after `npx prisma generate`.
ALTER TABLE "StudentGuardian" ADD CONSTRAINT "StudentGuardian_blockedById_fkey" FOREIGN KEY ("blockedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
