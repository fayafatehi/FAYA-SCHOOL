-- S5: nobody moves money alone. An invoice with a discount is saved as DRAFT
-- ("waiting for approval") and must be approved or rejected by somebody else
-- holding finance:approve. The reason is required with the discount; who
-- decided and when is stored. Old invoices with a discount and old refunds
-- stay as they are — the new columns start empty and no row is rewritten.
--
-- Run once on a database that already exists:
--   npx prisma db execute --file prisma/changes/2026-12-29-invoice-approval.postgresql.sql --schema prisma/schema.prisma
-- A new database gets the columns from `npx prisma db push`.
ALTER TABLE "Invoice" ADD COLUMN "discountReason" TEXT;
ALTER TABLE "Invoice" ADD COLUMN "decidedById" TEXT;
ALTER TABLE "Invoice" ADD COLUMN "decidedAt" TIMESTAMP(3);

-- Prisma names this foreign key like db push does, so the database stays in
-- sync with prisma/schema.prisma after `npx prisma generate`.
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
