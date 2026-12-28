import { db } from "@/lib/prisma"
import { getFreshSession } from "@/lib/auth/fresh-session"
import { hasPermission } from "@/lib/rbac"
import { TimetableClient } from "@/components/app/timetable-client"
import { ForbiddenScreen } from "@/components/app/forbidden"


export default async function TimetablePage() {
  const session = await getFreshSession()
  if (!session || !hasPermission(session.perms, "timetable:read")) return <ForbiddenScreen />

  const [classes, teachers, classSubjects] = await Promise.all([
    db.classRoom
      .findMany({
        where: { isActive: true },
        orderBy: [{ gradeLevel: { level: "asc" } }, { section: "asc" }],
        select: { id: true, name: true, nameAr: true },
      }),
    db.employee
      .findMany({
        where: { isTeacher: true, status: "ACTIVE" },
        orderBy: { fullName: "asc" },
        select: { id: true, fullName: true, fullNameAr: true },
      }),
    db.classSubject.findMany({
      where: { classRoom: { isActive: true } },
      orderBy: [{ classRoom: { gradeLevel: { level: "asc" } } }, { subject: { name: "asc" } }],
      select: {
        id: true,
        classRoomId: true,
        subject: { select: { name: true, nameAr: true, weeklyHours: true } },
        teacher: { select: { id: true, fullName: true, fullNameAr: true } },
      },
    }),
  ])

  return (
    <TimetableClient
      classes={classes}
      teachers={teachers.map((t) => ({ id: t.id, name: t.fullName, nameAr: t.fullNameAr ?? "" }))}
      classSubjects={classSubjects.map((cs) => ({
        id: cs.id,
        classRoomId: cs.classRoomId,
        subjectName: cs.subject.name,
        subjectNameAr: cs.subject.nameAr,
        teacherId: cs.teacher?.id ?? null,
        teacherName: cs.teacher?.fullName ?? null,
        teacherNameAr: cs.teacher?.fullNameAr ?? null,
        weeklyHours: cs.subject.weeklyHours,
      }))}
      canManage={hasPermission(session.perms, "timetable:manage")}
    />
  )
}
