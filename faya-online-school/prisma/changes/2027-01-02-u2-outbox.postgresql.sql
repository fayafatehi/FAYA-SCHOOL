-- U2: the outbox (see the SQLite file for the meaning of each column).
-- The statements are what Prisma itself writes, plus the LEGACY backfill.
--
-- Run once on a database that already exists:
--   npx prisma db execute --file prisma/changes/2027-01-02-u2-outbox.postgresql.sql --schema prisma/schema.prisma
ALTER TABLE "NotificationDelivery" ADD COLUMN "reason" TEXT;
ALTER TABLE "NotificationDelivery" ADD COLUMN "dedupeKey" TEXT NOT NULL DEFAULT '';
UPDATE "NotificationDelivery" SET "dedupeKey" = 'LEGACY:' || "id" WHERE "dedupeKey" = '';
ALTER TABLE "NotificationDelivery" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'BROADCAST';
ALTER TABLE "NotificationDelivery" ADD COLUMN "sourceId" TEXT;
ALTER TABLE "NotificationDelivery" ADD COLUMN "expireAt" TIMESTAMP(3);
ALTER TABLE "NotificationDelivery" ADD COLUMN "lastAttemptAt" TIMESTAMP(3);
ALTER TABLE "NotificationDelivery" ADD COLUMN "nextTryAt" TIMESTAMP(3);
ALTER TABLE "NotificationDelivery" ADD COLUMN "providerId" TEXT;
ALTER TABLE "AbsenceNotice" ADD COLUMN "deliveryId" TEXT;
CREATE UNIQUE INDEX "NotificationDelivery_dedupeKey_key" ON "NotificationDelivery"("dedupeKey");
