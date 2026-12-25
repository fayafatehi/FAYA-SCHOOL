-- 2026-12-25 lesson plans (C8): a teacher's preparation for one class-subject
-- lesson day — goals, steps, materials, homework, notes — drafted from the
-- timetable and the class's course lessons. Only the plan's teacher and portal
-- admins may open it.

CREATE TABLE "LessonPlan" (
    "id"          TEXT NOT NULL,
    "schoolId"    TEXT NOT NULL,
    "classRoomId" TEXT NOT NULL,
    "subjectId"   TEXT NOT NULL,
    "teacherId"   TEXT NOT NULL,
    "date"        TIMESTAMP(3) NOT NULL,
    "goals"       TEXT NOT NULL,
    "steps"       TEXT NOT NULL,
    "materials"   TEXT,
    "homework"    TEXT,
    "notes"       TEXT,
    "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"   TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LessonPlan_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LessonPlan_classRoomId_subjectId_date_key" ON "LessonPlan"("classRoomId", "subjectId", "date");
CREATE INDEX "LessonPlan_teacherId_date_idx" ON "LessonPlan"("teacherId", "date");

ALTER TABLE "LessonPlan" ADD CONSTRAINT "LessonPlan_school_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LessonPlan" ADD CONSTRAINT "LessonPlan_classRoom_fkey" FOREIGN KEY ("classRoomId") REFERENCES "ClassRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LessonPlan" ADD CONSTRAINT "LessonPlan_subject_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LessonPlan" ADD CONSTRAINT "LessonPlan_teacher_fkey" FOREIGN KEY ("teacherId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
