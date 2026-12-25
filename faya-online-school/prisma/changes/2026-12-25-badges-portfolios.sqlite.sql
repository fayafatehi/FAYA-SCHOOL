-- SQLite. FUT-09: achievement badges and digital student portfolios.
-- Adds BadgeDefinition, StudentBadge and PortfolioItem. Nothing existing is
-- touched or dropped; deleting a student removes their badges and portfolio
-- items, and deleting a badge definition removes its awards.
--
-- Run once on a database that already exists:
--   npx prisma db execute --file prisma/changes/2026-12-25-badges-portfolios.sqlite.sql --schema prisma/schema.prisma
-- A new database gets the tables from `npx prisma db push`.

CREATE TABLE "BadgeDefinition" (
    "id"            TEXT NOT NULL PRIMARY KEY,
    "schoolId"      TEXT NOT NULL,
    "code"          TEXT NOT NULL,
    "name"          TEXT NOT NULL,
    "nameAr"        TEXT NOT NULL,
    "description"   TEXT,
    "descriptionAr" TEXT,
    "icon"          TEXT NOT NULL DEFAULT '🏅',
    "color"         TEXT NOT NULL DEFAULT '#f59e0b',
    "rule"          TEXT,
    "threshold"     INTEGER,
    "isActive"      BOOLEAN NOT NULL DEFAULT true,
    "createdAt"     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BadgeDefinition_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "BadgeDefinition_schoolId_code_key" ON "BadgeDefinition"("schoolId", "code");
CREATE INDEX "BadgeDefinition_schoolId_idx" ON "BadgeDefinition"("schoolId");

CREATE TABLE "StudentBadge" (
    "id"          TEXT NOT NULL PRIMARY KEY,
    "studentId"   TEXT NOT NULL,
    "badgeId"     TEXT NOT NULL,
    "awardedAt"   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "awardedById" TEXT,
    "note"        TEXT,
    "revokedAt"   DATETIME,
    "revokedById" TEXT,
    CONSTRAINT "StudentBadge_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "StudentBadge_badgeId_fkey" FOREIGN KEY ("badgeId") REFERENCES "BadgeDefinition" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "StudentBadge_awardedById_fkey" FOREIGN KEY ("awardedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "StudentBadge_revokedById_fkey" FOREIGN KEY ("revokedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "StudentBadge_studentId_badgeId_key" ON "StudentBadge"("studentId", "badgeId");
CREATE INDEX "StudentBadge_badgeId_idx" ON "StudentBadge"("badgeId");
-- C4: a taken-back badge keeps its row (who and when), so a sync never
-- re-awards it automatically. No studentId index — it is not in the schema.

CREATE TABLE "PortfolioItem" (
    "id"            TEXT NOT NULL PRIMARY KEY,
    "studentId"     TEXT NOT NULL,
    "kind"          TEXT NOT NULL DEFAULT 'OTHER',
    "title"         TEXT NOT NULL,
    "titleAr"       TEXT,
    "description"   TEXT,
    "descriptionAr" TEXT,
    "url"           TEXT,
    "date"          DATETIME NOT NULL,
    "createdById"   TEXT NOT NULL,
    "createdAt"     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"     DATETIME NOT NULL,
    CONSTRAINT "PortfolioItem_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PortfolioItem_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "PortfolioItem_studentId_idx" ON "PortfolioItem"("studentId");
