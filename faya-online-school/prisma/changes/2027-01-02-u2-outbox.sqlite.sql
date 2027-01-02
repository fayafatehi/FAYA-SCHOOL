-- U2: the outbox. NotificationDelivery becomes the queue: every row carries
--   dedupeKey (unique — nothing goes out twice; old rows get LEGACY:<id>),
--   kind (the expiry and the priority come from it),
--   sourceId (the invoice / exam / event the row belongs to),
--   expireAt (after this the row makes no sense: EXPIRED),
--   lastAttemptAt / nextTryAt (the sender's claim and the growing pauses),
--   providerId (the provider's own id, for the results that come back later),
--   reason (why a row was CANCELLED or EXPIRED).
-- AbsenceNotice.deliveryId links the notice to its outbox row.
-- Backfill: existing rows keep their status and get LEGACY dedupe keys —
-- they are shown in the history as they are (U2: an old row from before the
-- change is still shown).
--
-- Run once on a database that already exists:
--   npx prisma db execute --file prisma/changes/2027-01-02-u2-outbox.sqlite.sql --schema prisma/schema.prisma
-- A new database gets the columns from `npx prisma db push`.
ALTER TABLE "NotificationDelivery" ADD COLUMN "reason" TEXT;
ALTER TABLE "NotificationDelivery" ADD COLUMN "dedupeKey" TEXT NOT NULL DEFAULT '';
UPDATE "NotificationDelivery" SET "dedupeKey" = 'LEGACY:' || "id" WHERE "dedupeKey" = '';
ALTER TABLE "NotificationDelivery" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'BROADCAST';
ALTER TABLE "NotificationDelivery" ADD COLUMN "sourceId" TEXT;
ALTER TABLE "NotificationDelivery" ADD COLUMN "expireAt" DATETIME;
ALTER TABLE "NotificationDelivery" ADD COLUMN "lastAttemptAt" DATETIME;
ALTER TABLE "NotificationDelivery" ADD COLUMN "nextTryAt" DATETIME;
ALTER TABLE "NotificationDelivery" ADD COLUMN "providerId" TEXT;
ALTER TABLE "AbsenceNotice" ADD COLUMN "deliveryId" TEXT;
CREATE UNIQUE INDEX "NotificationDelivery_dedupeKey_key" ON "NotificationDelivery"("dedupeKey");
