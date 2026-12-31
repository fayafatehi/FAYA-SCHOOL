-- SQLite. FUT-10 batch 1: GPS bus tracking.
-- Adds the VehicleLocationPing table (each device ping: position, speed,
-- heading, timestamps) and the Vehicle.deviceKey column the device
-- authenticates with. Nothing existing is touched or dropped; deleting a
-- vehicle removes its pings.
--
-- Run once on a database that already exists:
--   npx prisma db execute --file prisma/changes/2026-12-31-vehicle-tracking.sqlite.sql --schema prisma/schema.prisma
-- A new database gets the table from `npx prisma db push`.

ALTER TABLE "Vehicle" ADD COLUMN "deviceKey" TEXT;
CREATE UNIQUE INDEX "Vehicle_deviceKey_key" ON "Vehicle"("deviceKey");

CREATE TABLE "VehicleLocationPing" (
    "id"         TEXT NOT NULL PRIMARY KEY,
    "vehicleId"  TEXT NOT NULL,
    "lat"        REAL NOT NULL,
    "lng"        REAL NOT NULL,
    "speedKmh"   REAL,
    "headingDeg" REAL,
    "recordedAt" DATETIME NOT NULL,
    "receivedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source"     TEXT NOT NULL DEFAULT 'DEVICE',
    CONSTRAINT "VehicleLocationPing_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "VehicleLocationPing_vehicleId_recordedAt_idx" ON "VehicleLocationPing"("vehicleId", "recordedAt");
