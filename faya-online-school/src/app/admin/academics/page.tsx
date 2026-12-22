import { db } from "@/lib/prisma"
import { getSession } from "@/lib/auth/session"
import { getDictionary } from "@/lib/i18n"
import { hasPermission } from "@/lib/rbac"
import { AcademicsClient } from "@/components/app/academics-client"
import { ForbiddenScreen } from "@/components/app/forbidden"

export const instant = false

export default async function AcademicsPage() {
  const session = await getSession()
  if (!session || !hasPermission(session.perms, "academic:read")) return <ForbiddenScreen />

  const dict = getDictionary("en")
  void dict

  const [years, subjects, classes, teachers] = await Promise.all([
    db.academicYear.findMany({
      orderBy: { startDate: "desc" },
      include: { terms: { orderBy: { startDate: "asc" } }, _count: { select: { classes: true } } },
    }),
    db.subject.findMany({ orderBy: { code: "asc" }, include: { _count: { select: { classSubjects: true } } } }),
    db.classRoom.findMany({
      include: {
        gradeLevel: true,
        homeroomTeacher: { select: { id: true, fullName: true, fullNameAr: true } },
        classSubjects: {
          include: { subject: true, teacher: { select: { id: true, fullName: true, fullNameAr: true } } },
          orderBy: { subjectId: "asc" },
        },
        timetable: { include: { classSubject: { include: { subject: true } } }, orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }] },
        _count: { select: { enrollments: { where: { status: "ACTIVE" } } } },
      },
      orderBy: [{ gradeLevel: { level: "asc" } }, { section: "asc" }],
    }),
    db.employee.findMany({ where: { isTeacher: true, status: "ACTIVE" }, select: { id: true, fullName: true, fullNameAr: true }, orderBy: { fullName: "asc" } }),
  ])

  const iso = (d: Date) => d.toISOString()

  return (
    <AcademicsClient
      initialYears={years.map((y) => ({
        id: y.id,
        name: y.name,
        nameAr: y.nameAr,
        startDate: iso(y.startDate),
        endDate: iso(y.endDate),
        isActive: y.isActive,
        terms: y.terms.map((t) => ({
          id: t.id,
          name: t.name,
          nameAr: t.nameAr,
          startDate: iso(t.startDate),
          endDate: iso(t.endDate),
          isActive: t.isActive,
        })),
        _count: { classes: y._count.classes },
      }))}
      initialSubjects={subjects.map((s) => ({
        id: s.id,
        code: s.code,
        name: s.name,
        nameAr: s.nameAr,
        weeklyHours: s.weeklyHours,
        isActive: s.isActive,
        _count: { classSubjects: s._count.classSubjects },
      }))}
      initialClasses={classes.map((c) => ({
        id: c.id,
        name: c.name,
        nameAr: c.nameAr,
        section: c.section ?? "A",
        capacity: c.capacity,
        gradeLevel: { level: c.gradeLevel.level, name: c.gradeLevel.name, nameAr: c.gradeLevel.nameAr },
        homeroomTeacher: c.homeroomTeacher
          ? { id: c.homeroomTeacher.id, fullName: c.homeroomTeacher.fullName, fullNameAr: c.homeroomTeacher.fullNameAr ?? "" }
          : null,
        classSubjects: c.classSubjects.map((cs) => ({
          id: cs.id,
          subject: { id: cs.subject.id, name: cs.subject.name, nameAr: cs.subject.nameAr, code: cs.subject.code },
          teacher: cs.teacher
            ? { id: cs.teacher.id, fullName: cs.teacher.fullName, fullNameAr: cs.teacher.fullNameAr ?? "" }
            : null,
        })),
        timetable: c.timetable.map((slot) => ({
          id: slot.id,
          dayOfWeek: slot.dayOfWeek,
          startTime: slot.startTime,
          endTime: slot.endTime,
          room: slot.room,
          classSubject: {
            subject: { name: slot.classSubject.subject.name, nameAr: slot.classSubject.subject.nameAr },
          },
        })),
        _count: { enrollments: c._count.enrollments },
      }))}
      teachers={teachers.map((tc) => ({ id: tc.id, fullName: tc.fullName, fullNameAr: tc.fullNameAr ?? "" }))}
      canManage={hasPermission(session.perms, "academic:manage") || hasPermission(session.perms, "classes:manage") || hasPermission(session.perms, "subjects:manage")}
    />
  )
}
