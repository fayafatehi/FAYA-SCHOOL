-- PostgreSQL. FUT-09: achievement badges and digital student portfolios.
-- Adds BadgeDefinition, StudentBadge and PortfolioItem. Nothing existing is
-- touched or dropped; deleting a student removes their badges and portfolio
-- items, and deleting a badge definition removes its awards.
-- C4: StudentBadge gains revokedAt/revokedById (a taken-back badge keeps its
-- row), and the stray StudentBadge_studentId_idx is NOT created — it is not
-- in the Prisma schema.
--
-- Run once on a database that already exists:
--   npx prisma db execute --file prisma/changes/2026-12-25-badges-portfolios.postgresql.sql --schema prisma/schema.prisma
-- A new database gets the tables from `npx prisma db push`.

CREATE TABLE "BadgeDefinition" (
    "id"            TEXT NOT NULL,
    "schoolId"      TEXT NOT NULL,
    "code"          TEXT NOT NULL,
    "name"          TEXT NOT NULL,
    "nameAr"        TEXT NOT NULL,
    "description"   TEXT,
    "descriptionAr" TEXT,
    "icon"          TEXT NOT NULL DEFAULT E'\uD83C\uDFC5',
    "color"         TEXT NOT NULL DEFAULT '#f59e0b',
    "rule"          TEXT,
    "threshold"     INTEGER,
    "isActive"      BOOLEAN NOT NULL DEFAULT true,
    "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BadgeDefinition_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BadgeDefinition_schoolId_code_key" ON "BadgeDefinition"("schoolId", "code");
CREATE INDEX "BadgeDefinition_schoolId_idx" ON "BadgeDefinition"("schoolId");

CREATE TABLE "StudentBadge" (
    "id"          TEXT NOT NULL,
    "studentId"   TEXT NOT NULL,
    "badgeId"     TEXT NOT NULL,
    "awardedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "awardedById" TEXT,
    "note"        TEXT,
    "revokedAt"   TIMESTAMP(3),
    "revokedById" TEXT,

    CONSTRAINT "StudentBadge_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StudentBadge_studentId_badgeId_key" ON "StudentBadge"("studentId", "badgeId");
CREATE INDEX "StudentBadge_badgeId_idx" ON "StudentBadge"("badgeId");
-- C4: a taken-back badge keeps its row (who and when), so a sync never
-- re-awards it automatically. No studentId index — it is not in the schema.
ALTER TABLE "StudentBadge" ADD CONSTRAINT "StudentBadge_revokedById_fkey" FOREIGN KEY ("revokedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "PortfolioItem" (
    "id"            TEXT NOT NULL,
    "studentId"     TEXT NOT NULL,
    "kind"          TEXT NOT NULL DEFAULT 'OTHER',
    "title"         TEXT NOT NULL,
    "titleAr"       TEXT,
    "description"   TEXT,
    "descriptionAr" TEXT,
    "fileUrl"       TEXT,
    "fileName"      TEXT,
    "date"          TIMESTAMP(3) NOT NULL,
    "createdById"   TEXT NOT NULL,
    "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"     TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PortfolioItem_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PortfolioItem_studentId_idx" ON "PortfolioItem"("studentId");

ALTER TABLE "BadgeDefinition" ADD CONSTRAINT "BadgeDefinition_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "StudentBadge" ADD CONSTRAINT "StudentBadge_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudentBadge" ADD CONSTRAINT "StudentBadge_badgeId_fkey" FOREIGN KEY ("badgeId") REFERENCES "BadgeDefinition"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudentBadge" ADD CONSTRAINT "StudentBadge_awardedById_fkey" FOREIGN KEY ("awardedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PortfolioItem" ADD CONSTRAINT "PortfolioItem_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PortfolioItem" ADD CONSTRAINT "PortfolioItem_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- C5: portfolio comments (teachers and portal admins comment on items) and
-- the file column replaces the free link field: fileUrl holds the SERVER-MADE
-- name inside .data/uploads (pf-*.ext) and is never sent to screens; the
-- screen shows fileName and downloads through the protected file route.
CREATE TABLE "PortfolioComment" (
    "id"        TEXT NOT NULL,
    "itemId"    TEXT NOT NULL,
    "authorId"  TEXT NOT NULL,
    "body"      TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PortfolioComment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PortfolioComment_itemId_idx" ON "PortfolioComment"("itemId");
ALTER TABLE "PortfolioComment" ADD CONSTRAINT "PortfolioComment_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "PortfolioItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PortfolioComment" ADD CONSTRAINT "PortfolioComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
