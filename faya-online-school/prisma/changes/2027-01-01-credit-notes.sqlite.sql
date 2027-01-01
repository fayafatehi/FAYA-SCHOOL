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
--   npx prisma db execute --file prisma/changes/2027-01-01-credit-notes.sqlite.sql --schema prisma/schema.prisma
-- A new database gets everything from `npx prisma db push`.
ALTER TABLE "Invoice" ADD COLUMN "credited" REAL NOT NULL DEFAULT 0;
ALTER TABLE "Invoice" ADD COLUMN "refunded" REAL NOT NULL DEFAULT 0;
ALTER TABLE "Refund" ADD COLUMN "paidById" TEXT REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Refund" ADD COLUMN "paidAt" DATETIME;
ALTER TABLE "Refund" ADD COLUMN "method" TEXT;
ALTER TABLE "Refund" ADD COLUMN "walletName" TEXT;
ALTER TABLE "Refund" ADD COLUMN "reference" TEXT;

CREATE TABLE "CreditNote" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "schoolId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "creditNo" TEXT NOT NULL,
    "amount" REAL NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requestedById" TEXT,
    "decidedById" TEXT,
    "decidedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CreditNote_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CreditNote_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CreditNote_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "CreditNote_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "CreditNote_creditNo_key" ON "CreditNote"("creditNo");
CREATE INDEX "CreditNote_invoiceId_idx" ON "CreditNote"("invoiceId");
CREATE INDEX "CreditNote_status_idx" ON "CreditNote"("status");
