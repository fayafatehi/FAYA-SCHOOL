-- M5: the daily closing. Closing + ClosingLine; Payment and Refund remember
-- the closing that counted them (closingId, null until then — every payment
-- and paid-back refund made BEFORE this change stays without a closing, and
-- the screen says once how many there are and what they add up to).
--
-- Run once on a database that already exists:
--   npx prisma db execute --file prisma/changes/2027-01-01-daily-closing.sqlite.sql --schema prisma/schema.prisma
-- A new database gets everything from `npx prisma db push`.
CREATE TABLE "Closing" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "schoolId" TEXT NOT NULL,
    "closingNo" TEXT NOT NULL,
    "from" DATETIME NOT NULL,
    "to" DATETIME NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "closedById" TEXT,
    "confirmedById" TEXT,
    "confirmedAt" DATETIME,
    "note" TEXT,
    "sentBackReason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Closing_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Closing_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Closing_confirmedById_fkey" FOREIGN KEY ("confirmedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Closing_closingNo_key" ON "Closing"("closingNo");
CREATE INDEX "Closing_schoolId_idx" ON "Closing"("schoolId");
CREATE INDEX "Closing_status_idx" ON "Closing"("status");
CREATE TABLE "ClosingLine" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "closingId" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "walletName" TEXT,
    "countPayments" INTEGER NOT NULL DEFAULT 0,
    "received" REAL NOT NULL DEFAULT 0,
    "givenBack" REAL NOT NULL DEFAULT 0,
    "expected" REAL NOT NULL DEFAULT 0,
    "counted" REAL,
    "difference" REAL,
    CONSTRAINT "ClosingLine_closingId_fkey" FOREIGN KEY ("closingId") REFERENCES "Closing" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "ClosingLine_closingId_idx" ON "ClosingLine"("closingId");

ALTER TABLE "Payment" ADD COLUMN "closingId" TEXT REFERENCES "Closing"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Refund" ADD COLUMN "closingId" TEXT REFERENCES "Closing"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Payment_closingId_idx" ON "Payment"("closingId");
CREATE INDEX "Refund_closingId_idx" ON "Refund"("closingId");
