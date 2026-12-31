-- PostgreSQL. L4.9: ONE change file for the whole bus/handover delta —
-- replaces the three FUT-era files (2026-12-31-vehicle-tracking,
-- 2026-12-31-transport-signatures, 2026-12-31-k5-bus), which were written
-- against the FUT branches' schema and failed on every database built from
-- main (they dropped a Vehicle.deviceKey column main does not have).
-- Generated with `prisma migrate diff` from the state the earlier change
-- files leave a database in (main + the message-review and absence-notices
-- files) straight to the current schema: the hashed GPS/driver keys, the
-- trip windows, the VehicleLocationPing, TransportHandoverSignature and
-- TransportPickupPerson tables and their indexes — nothing existing is
-- touched. No role script is needed. IMPORTANT: existing device keys STOP
-- WORKING (a hash cannot replace a stored plaintext) — issue new GPS and
-- driver keys from the transport screen after deploying.
--
-- Run once on a database that already ran ALL the earlier change files,
-- after a backup:
--   npx prisma db execute --file prisma/changes/2026-12-31-bus.postgresql --schema prisma/schema.prisma
-- A new database gets everything from `npx prisma db push`.


-- AlterTable
ALTER TABLE "Vehicle" ADD COLUMN     "deviceKeyHash" TEXT,
ADD COLUMN     "driverKeyExpiresAt" TIMESTAMP(3),
ADD COLUMN     "driverKeyHash" TEXT;

-- AlterTable
ALTER TABLE "TransportRoute" ADD COLUMN     "tripEndAfternoon" TEXT,
ADD COLUMN     "tripEndMorning" TEXT,
ADD COLUMN     "tripStartAfternoon" TEXT,
ADD COLUMN     "tripStartMorning" TEXT;

-- CreateTable
CREATE TABLE "VehicleLocationPing" (
    "id" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "speedKmh" DOUBLE PRECISION,
    "headingDeg" DOUBLE PRECISION,
    "recordedAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source" TEXT NOT NULL DEFAULT 'DEVICE',

    CONSTRAINT "VehicleLocationPing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TransportHandoverSignature" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "routeId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "stopName" TEXT,
    "signedByName" TEXT NOT NULL,
    "signatureData" TEXT NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source" TEXT NOT NULL DEFAULT 'DEVICE',
    "trip" TEXT NOT NULL,
    "tripDay" TIMESTAMP(3) NOT NULL,
    "pickupPersonId" TEXT,
    "handedToName" TEXT NOT NULL,
    "allowedByPhone" BOOLEAN NOT NULL DEFAULT false,
    "allowedByStaff" TEXT,
    "allowedByStaffId" TEXT,

    CONSTRAINT "TransportHandoverSignature_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TransportPickupPerson" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "relation" TEXT NOT NULL,
    "createdById" TEXT,

    CONSTRAINT "TransportPickupPerson_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VehicleLocationPing_vehicleId_recordedAt_idx" ON "VehicleLocationPing"("vehicleId", "recordedAt");

-- CreateIndex
CREATE INDEX "TransportHandoverSignature_vehicleId_capturedAt_idx" ON "TransportHandoverSignature"("vehicleId", "capturedAt");

-- CreateIndex
CREATE INDEX "TransportHandoverSignature_studentId_capturedAt_idx" ON "TransportHandoverSignature"("studentId", "capturedAt");

-- CreateIndex
CREATE INDEX "TransportHandoverSignature_schoolId_capturedAt_idx" ON "TransportHandoverSignature"("schoolId", "capturedAt");

-- CreateIndex
CREATE UNIQUE INDEX "TransportHandoverSignature_studentId_tripDay_trip_direction_key" ON "TransportHandoverSignature"("studentId", "tripDay", "trip", "direction");

-- CreateIndex
CREATE INDEX "TransportPickupPerson_studentId_idx" ON "TransportPickupPerson"("studentId");

-- CreateIndex
CREATE UNIQUE INDEX "Vehicle_deviceKeyHash_key" ON "Vehicle"("deviceKeyHash");

-- CreateIndex
CREATE UNIQUE INDEX "Vehicle_driverKeyHash_key" ON "Vehicle"("driverKeyHash");

-- AddForeignKey
ALTER TABLE "VehicleLocationPing" ADD CONSTRAINT "VehicleLocationPing_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransportHandoverSignature" ADD CONSTRAINT "TransportHandoverSignature_pickupPersonId_fkey" FOREIGN KEY ("pickupPersonId") REFERENCES "TransportPickupPerson"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransportHandoverSignature" ADD CONSTRAINT "TransportHandoverSignature_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransportHandoverSignature" ADD CONSTRAINT "TransportHandoverSignature_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransportHandoverSignature" ADD CONSTRAINT "TransportHandoverSignature_routeId_fkey" FOREIGN KEY ("routeId") REFERENCES "TransportRoute"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransportHandoverSignature" ADD CONSTRAINT "TransportHandoverSignature_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransportPickupPerson" ADD CONSTRAINT "TransportPickupPerson_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

