import { db } from "@/lib/prisma"
import { getFreshSession } from "@/lib/auth/fresh-session"
import { hasPermission } from "@/lib/rbac"
import { staffHasPermission } from "@/lib/student-access"
import { LmsClient } from "@/components/app/lms-client"
import { ForbiddenScreen } from "@/components/app/forbidden"

/** Phase 6: LMS & examinations administration (courses, question bank, exams, grading, report cards). */
export default async function LmsPage() {
  const session = await getFreshSession()
  // R5: staff open this screen when their rights cover reading the LMS or
  // managing exams/grades. A super administrator could always open it (the
  // "*" wildcard); school admin and academic manager hold exams:manage /
  // grades:manage. Teachers hold lms:read but are bounced to /portal by the
  // admin layout, which stays untouched.
  const canOpen =
    !!session &&
    (staffHasPermission(session.roles, "lms:read") ||
      staffHasPermission(session.roles, "exams:manage") ||
      staffHasPermission(session.roles, "grades:manage"))
  if (!canOpen) return <ForbiddenScreen />

  const [classes, subjects, terms] = await Promise.all([
    db.classRoom
      .findMany({ where: { isActive: true }, orderBy: [{ gradeLevel: { level: "asc" } }, { section: "asc" }], select: { id: true, name: true, nameAr: true } })
      .then((cs) => cs.map((c) => ({ id: c.id, name: c.name, nameAr: c.nameAr }))),
    db.subject.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, nameAr: true } }),
    db.term.findMany({ orderBy: { startDate: "desc" }, select: { id: true, name: true, nameAr: true, isActive: true } }),
  ])

  return (
    <LmsClient
      classes={classes}
      subjects={subjects}
      terms={terms}
      canManage={hasPermission(session.perms, "lms:manage")}
      canManageExams={hasPermission(session.perms, "exams:manage")}
      canGrade={hasPermission(session.perms, "exams:grade")}
      canManageGrades={hasPermission(session.perms, "grades:manage")}
    />
  )
}
