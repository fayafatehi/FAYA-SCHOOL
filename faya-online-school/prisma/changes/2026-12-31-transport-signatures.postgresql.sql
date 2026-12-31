-- PostgreSQL. FUT-10 batch 2: digital handover signatures.
-- Adds the TransportHandoverSignature table: when the bus hands a student to
-- their guardian (DROPOFF) or takes them aboard (PICKUP), the responsible
-- adult signs on the driver's device and the device posts the image with the
-- vehicle's device key. Nothing existing is touched or dropped.
--
-- Run once on a database that already exists:
--   npx prisma db execute --file prisma/changes/2026-12-31-transport-signatures.postgresql.sql --schema prisma/schema.prisma
-- A new database gets the table from `npx prisma db push`.

CREATE TABLE "TransportHandoverSignature" (
    "id"            TEXT NOT NULL,
    "schoolId"      TEXT NOT NULL,
    "vehicleId"     TEXT NOT NULL,
    "routeId"       TEXT NOT NULL,
    "studentId"     TEXT NOT NULL,
    "direction"     TEXT NOT NULL,
    "stopName"      TEXT,
    "signedByName"  TEXT NOT NULL,
    "signatureData" TEXT NOT NULL,
    "capturedAt"    TIMESTAMP(3) NOT NULL,
    "receivedAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source"        TEXT NOT NULL DEFAULT 'DEVICE',

    CONSTRAINT "TransportHandoverSignature_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TransportHandoverSignature_vehicleId_capturedAt_idx" ON "TransportHandoverSignature"("vehicleId", "capturedAt");
CREATE INDEX "TransportHandoverSignature_studentId_capturedAt_idx" ON "TransportHandoverSignature"("studentId", "capturedAt");
CREATE INDEX "TransportHandoverSignature_schoolId_capturedAt_idx" ON "TransportHandoverSignature"("schoolId", "capturedAt");

ALTER TABLE "TransportHandoverSignature" ADD CONSTRAINT "TransportHandoverSignature_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TransportHandoverSignature" ADD CONSTRAINT "TransportHandoverSignature_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TransportHandoverSignature" ADD CONSTRAINT "TransportHandoverSignature_routeId_fkey" FOREIGN KEY ("routeId") REFERENCES "TransportRoute" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TransportHandoverSignature" ADD CONSTRAINT "TransportHandoverSignature_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
