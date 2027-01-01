-- M4: instalments with their own due dates. A plan holds 2 to 12 parts whose
-- sum is exactly the invoice's total; what is PAID of a part is never stored
-- — it is worked out from the invoice's numbers (src/lib/instalments.ts).
-- No backfill: no invoice had a plan before this change. The invoice also
-- remembers why it got its plan (planReason, for staff only).
--
-- Run once on a database that already exists:
--   npx prisma db execute --file prisma/changes/2027-01-01-instalments.postgresql.sql --schema prisma/schema.prisma
-- A new database gets the table from `npx prisma db push`. The statements
-- below are what Prisma itself writes.
ALTER TABLE "Invoice" ADD COLUMN     "planReason" TEXT;
CREATE TABLE "Instalment" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    CONSTRAINT "Instalment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Instalment_invoiceId_idx" ON "Instalment"("invoiceId");
CREATE UNIQUE INDEX "Instalment_invoiceId_number_key" ON "Instalment"("invoiceId", "number");
ALTER TABLE "Instalment" ADD CONSTRAINT "Instalment_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
