-- PostgreSQL. K3 (plan v3): message review.
-- Adds the MessageReviewLog table and the ConcernReport.aboutMessageId
-- column ("report this message"). Nothing existing is touched or dropped.
--
-- Run once on a database that already exists, after a backup:
--   npx prisma db execute --file prisma/changes/2026-12-31-message-review.postgresql.sql --schema prisma/schema.prisma
-- A new database gets the table from `npx prisma db push`.
-- After this file run `npx tsx prisma/changes/2026-12-31-message-review-permission.ts`.

ALTER TABLE "ConcernReport" ADD COLUMN "aboutMessageId" TEXT;

CREATE TABLE "MessageReviewLog" (
    "id"             TEXT NOT NULL,
    "schoolId"       TEXT NOT NULL,
    "reviewerUserId" TEXT NOT NULL,
    "targetKind"     TEXT NOT NULL,
    "targetId"       TEXT NOT NULL,
    "periodFrom"     TIMESTAMP(3) NOT NULL,
    "periodTo"       TIMESTAMP(3) NOT NULL,
    "reason"         TEXT NOT NULL,
    "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MessageReviewLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "MessageReviewLog_schoolId_createdAt_idx" ON "MessageReviewLog"("schoolId", "createdAt");

ALTER TABLE "MessageReviewLog" ADD CONSTRAINT "MessageReviewLog_reviewerUserId_fkey" FOREIGN KEY ("reviewerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
