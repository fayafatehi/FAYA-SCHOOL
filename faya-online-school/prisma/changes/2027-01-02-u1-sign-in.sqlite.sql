-- U1: two-step sign-in and sessions that end.
--   User.mfaPendingSecret — the key waits here until the first code confirms
--     it; an earlier two-step sign-in stays as it is until then.
--   User.lastTotpStep — the last used 30-second step; a code counts once
--     because a guarded update claims the step (0 is never a real step).
--   User.sessionVersion — raised on every password change, two-step change
--     and "sign out everywhere"; sessions signed before it stop working.
--   LoginAttempt.stage — which step the attempt belonged to (PASSWORD or
--     MFA); a code sign-in leaves its row too, as the point asks.
--   RecoveryCode — ten one-time codes per generation, shown once, stored
--     only as a hash.
-- No backfill: nobody has two-step sign-in set yet, and every existing
-- session keeps working (a token without a version counts as 0).
--
-- Run once on a database that already exists:
--   npx prisma db execute --file prisma/changes/2027-01-02-u1-sign-in.sqlite.sql --schema prisma/schema.prisma
-- A new database gets the columns and the table from `npx prisma db push`.
ALTER TABLE "User" ADD COLUMN "mfaPendingSecret" TEXT;
ALTER TABLE "LoginAttempt" ADD COLUMN "stage" TEXT NOT NULL DEFAULT 'PASSWORD';
ALTER TABLE "User" ADD COLUMN "lastTotpStep" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "User" ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;
CREATE TABLE "RecoveryCode" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "usedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RecoveryCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "RecoveryCode_userId_idx" ON "RecoveryCode"("userId");
