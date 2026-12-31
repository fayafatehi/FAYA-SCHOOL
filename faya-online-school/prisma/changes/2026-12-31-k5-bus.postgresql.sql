-- PostgreSQL. K5 (plan v3 part B): bus, handover records and the driver screen.
-- 1. The vehicle keys move from readable secrets to SHA-256 hashes, with a
--    separate, expiring key for the driver's tablet. EXISTING KEYS STOP
--    WORKING (a hash cannot be derived from a stored plaintext) — the school
--    issues new ones from the transport screen after running this file.
-- 2. Routes gain morning/afternoon trip windows.
-- 3. Handover records gain trip scoping (one per child+trip+direction) and
--    the pickup-person / phone-authorization marks.
-- 4. New table: the school-added pickup people per child.
-- Nothing else is touched; no role script is needed.
--
-- Run once on a database that already exists, after a backup:
--   npx prisma db execute --file prisma/changes/2026-12-31-k5-bus.sqlite.sql --schema prisma/schema.prisma
-- A new database gets everything from `npx prisma db push`.
-- (Handover records made before this file keep trip 'MORNING' and the epoch
-- trip day; the school's records start fresh with the new uniqueness.)

ALTER TABLE "Vehicle" DROP COLUMN "deviceKey";
ALTER TABLE "Vehicle" ADD COLUMN "deviceKeyHash" TEXT;
ALTER TABLE "Vehicle" ADD COLUMN "driverKeyHash" TEXT;
ALTER TABLE "Vehicle" ADD COLUMN "driverKeyExpiresAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "Vehicle_deviceKeyHash_key" ON "Vehicle"("deviceKeyHash");
CREATE UNIQUE INDEX "Vehicle_driverKeyHash_key" ON "Vehicle"("driverKeyHash");

ALTER TABLE "TransportRoute" ADD COLUMN "tripStartMorning" TEXT;
ALTER TABLE "TransportRoute" ADD COLUMN "tripEndMorning" TEXT;
ALTER TABLE "TransportRoute" ADD COLUMN "tripStartAfternoon" TEXT;
ALTER TABLE "TransportRoute" ADD COLUMN "tripEndAfternoon" TEXT;

ALTER TABLE "TransportHandoverSignature" ADD COLUMN "trip" TEXT NOT NULL DEFAULT 'MORNING';
ALTER TABLE "TransportHandoverSignature" ADD COLUMN "tripDay" TIMESTAMP(3) NOT NULL DEFAULT '1970-01-01 00:00:00';
ALTER TABLE "TransportHandoverSignature" ADD COLUMN "pickupPersonId" TEXT;
ALTER TABLE "TransportHandoverSignature" ADD COLUMN "handedToName" TEXT NOT NULL DEFAULT '';
ALTER TABLE "TransportHandoverSignature" ADD COLUMN "allowedByPhone" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "TransportHandoverSignature" ADD COLUMN "allowedByStaff" TEXT;
CREATE UNIQUE INDEX "TransportHandoverSignature_studentId_tripDay_trip_direction_key" ON "TransportHandoverSignature"("studentId", "tripDay", "trip", "direction");

CREATE TABLE "TransportPickupPerson" (
    "id"          TEXT NOT NULL,
    "schoolId"    TEXT NOT NULL,
    "studentId"   TEXT NOT NULL,
    "name"        TEXT NOT NULL,
    "phone"       TEXT NOT NULL,
    "relation"    TEXT NOT NULL,
    "createdById" TEXT,

    CONSTRAINT "TransportPickupPerson_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TransportPickupPerson_studentId_idx" ON "TransportPickupPerson"("studentId");

ALTER TABLE "TransportPickupPerson" ADD CONSTRAINT "TransportPickupPerson_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TransportPickupPerson" ADD CONSTRAINT "TransportPickupPerson_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;
