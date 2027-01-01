-- M2: payment by wallet. Payments and payment requests remember the wallet's
-- name exactly as it was on that day (the school's wallet list can change
-- later). Old rows keep the column empty — no payment before M2 was made by
-- wallet.
--
-- Run once on a database that already exists:
--   npx prisma db execute --file prisma/changes/2027-01-01-wallets.postgresql.sql --schema prisma/schema.prisma
-- A new database gets the columns from `npx prisma db push`. The statements
-- below are what Prisma itself writes.
ALTER TABLE "Payment" ADD COLUMN "walletName" TEXT;
ALTER TABLE "PaymentIntent" ADD COLUMN "walletName" TEXT;
