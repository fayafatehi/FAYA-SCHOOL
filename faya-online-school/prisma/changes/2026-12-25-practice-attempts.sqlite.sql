-- SQLite. FUT-05 batch 2: spaced-repetition memory for practice quizzes.
-- One row per answered question per submission. Nothing existing is touched.
--
-- Run once on a database that already exists:
--   npx prisma db execute --file prisma/changes/2026-12-25-practice-attempts.sqlite.sql --schema prisma/schema.prisma
-- A new database gets the table from `npx prisma db push`.

CREATE TABLE "PracticeQuizAttempt" (
    "id"          TEXT NOT NULL PRIMARY KEY,
    "studentId"   TEXT NOT NULL,
    "questionId"  TEXT NOT NULL,
    "quizId"      TEXT NOT NULL,
    "correct"     BOOLEAN NOT NULL,
    "submittedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PracticeQuizAttempt_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PracticeQuizAttempt_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "QuestionBank" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PracticeQuizAttempt_quizId_questionId_key" ON "PracticeQuizAttempt"("quizId", "questionId");
CREATE INDEX "PracticeQuizAttempt_studentId_questionId_idx" ON "PracticeQuizAttempt"("studentId", "questionId");
-- D2: a quiz is handed in ONCE — (quizId, questionId) is unique and every
-- second hand-in answers 409. The old learned and answer columns are gone;
-- the 1/3/7-day ladder comes from the saved attempts alone.
