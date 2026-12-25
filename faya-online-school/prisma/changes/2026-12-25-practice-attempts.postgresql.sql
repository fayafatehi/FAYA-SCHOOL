-- PostgreSQL. FUT-05 batch 2: spaced-repetition memory for practice quizzes.
-- One row per answered question per submission. Nothing existing is touched.
--
-- Run once on a database that already exists:
--   npx prisma db execute --file prisma/changes/2026-12-25-practice-attempts.postgresql.sql --schema prisma/schema.prisma
-- A new database gets the table from `npx prisma db push`.

CREATE TABLE "PracticeQuizAttempt" (
    "id"          TEXT NOT NULL,
    "studentId"   TEXT NOT NULL,
    "questionId"  TEXT NOT NULL,
    "quizId"      TEXT NOT NULL,
    "answer"      TEXT,
    "correct"     BOOLEAN NOT NULL,
    "learned"     BOOLEAN NOT NULL DEFAULT false,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PracticeQuizAttempt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PracticeQuizAttempt_quizId_questionId_key" ON "PracticeQuizAttempt"("quizId", "questionId");
-- C6: a quiz id in the signed token is saved with the attempts, (quizId,
-- questionId) is unique, and handing the same quiz in again sets learned.

CREATE INDEX "PracticeQuizAttempt_studentId_questionId_idx" ON "PracticeQuizAttempt"("studentId", "questionId");

ALTER TABLE "PracticeQuizAttempt" ADD CONSTRAINT "PracticeQuizAttempt_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PracticeQuizAttempt" ADD CONSTRAINT "PracticeQuizAttempt_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "QuestionBank"("id") ON DELETE CASCADE ON UPDATE CASCADE;
