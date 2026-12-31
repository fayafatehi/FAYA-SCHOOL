-- PostgreSQL. FUT-10 batch 1: GPS bus tracking.
-- Adds the VehicleLocationPing table and the Vehicle.deviceKey column.
-- Nothing existing is touched or dropped; deleting a vehicle removes its
-- pings.
--
-- Run once on a database that already exists:
--   npx prisma db execute --file prisma/changes/2026-12-31-vehicle-tracking.postgresql.sql --schema prisma/schema.prisma
-- A new database gets the table from `npx prisma db push`.

ALTER TABLE "Vehicle" ADD COLUMN "deviceKey" TEXT;
CREATE UNIQUE INDEX "Vehicle_deviceKey_key" ON "Vehicle"("deviceKey");

CREATE TABLE "VehicleLocationPing" (
    "id"         TEXT NOT NULL PRIMARY KEY,
    "vehicleId"  TEXT NOT NULL,
    "lat"        DOUBLE PRECISION NOT NULL,
    "lng"        DOUBLE PRECISION NOT NULL,
    "speedKmh"   DOUBLE PRECISION,
    "headingDeg" DOUBLE PRECISION,
    "recordedAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source"     TEXT NOT NULL DEFAULT 'DEVICE',
    CONSTRAINT "VehicleLocationPing_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "VehicleLocationPing_vehicleId_recordedAt_idx" ON "VehicleLocationPing"("vehicleId", "recordedAt");
