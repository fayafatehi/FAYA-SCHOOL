-- M3: credit notes and the rule for what is owed (src/lib/invoice-money.ts).
-- Invoice learns credited (taken off by APPROVED credit notes) and refunded
-- (actually paid back to the family). Refund learns who paid it out, when and
-- by which channel. New table CreditNote.
--
-- NO backfill on purpose: refunds that were PAID before this change keep
-- invoice.refunded = 0, so no family suddenly owes money again. Only refunds
-- marked as paid AFTER this change join refunded.
--
-- Run once on a database that already exists:
--   npx prisma db execute --file prisma/changes/2027-01-01-credit-notes.postgresql.sql --schema prisma/schema.prisma
-- A new database gets everything from `npx prisma db push`. The statements
-- below are what Prisma itself writes.
ALTER TABLE "Invoice" ADD COLUMN     "credited" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "refunded" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "Refund" ADD COLUMN     "method" TEXT,
ADD COLUMN     "paidAt" TIMESTAMP(3),
ADD COLUMN     "paidById" TEXT,
ADD COLUMN     "reference" TEXT,
ADD COLUMN     "walletName" TEXT;
CREATE TABLE "CreditNote" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "creditNo" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requestedById" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CreditNote_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CreditNote_creditNo_key" ON "CreditNote"("creditNo");
CREATE INDEX "CreditNote_invoiceId_idx" ON "CreditNote"("invoiceId");
CREATE INDEX "CreditNote_status_idx" ON "CreditNote"("status");
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_paidById_fkey" FOREIGN KEY ("paidById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
