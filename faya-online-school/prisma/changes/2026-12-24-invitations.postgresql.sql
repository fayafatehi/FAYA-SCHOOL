-- PostgreSQL. Adds the Invitation table for the links that give students, guardians and
-- staff their login. Nothing that exists is changed, so every login and every
-- link between a parent and a child stays as it is.
--
-- Run once on a database that already exists:
--   npx prisma db execute --file prisma/changes/2026-12-24-invitations.postgresql.sql --schema prisma/schema.prisma
-- A new database gets the table from `npx prisma db push`.
CREATE TABLE "Invitation" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "studentId" TEXT,
    "guardianId" TEXT,
    "employeeId" TEXT,
    "roleKey" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acceptedById" TEXT,
    "acceptedAt" TIMESTAMP(3),
    "madeLogin" BOOLEAN NOT NULL DEFAULT false,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "Invitation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Invitation_tokenHash_key" ON "Invitation"("tokenHash");

CREATE INDEX "Invitation_status_idx" ON "Invitation"("status");

CREATE INDEX "Invitation_studentId_idx" ON "Invitation"("studentId");

CREATE INDEX "Invitation_guardianId_idx" ON "Invitation"("guardianId");

CREATE INDEX "Invitation_employeeId_idx" ON "Invitation"("employeeId");

ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_guardianId_fkey" FOREIGN KEY ("guardianId") REFERENCES "Guardian"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

