-- U3: the real providers (Resend for e-mail, Meta for WhatsApp).
--   NotificationDelivery.payload — the JSON the sender needs beyond the
--   text: the WhatsApp template kind, the language and its values, or the
--   rendered e-mail html. No backfill: nothing was queued with a real
--   provider before this change.
--
-- Run once on a database that already exists:
--   npx prisma db execute --file prisma/changes/2027-01-02-u3-providers.sqlite.sql --schema prisma/schema.prisma
-- A new database gets the column from `npx prisma db push`.
ALTER TABLE "NotificationDelivery" ADD COLUMN "payload" TEXT;
