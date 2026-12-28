import { db } from "@/lib/prisma"
import { getFreshSession } from "@/lib/auth/fresh-session"
import { hasPermission } from "@/lib/rbac"
import { staffHasPermission } from "@/lib/student-access"
import { AttendanceClient } from "@/components/app/attendance-client"
import { ForbiddenScreen } from "@/components/app/forbidden"


export default async function AttendancePage() {
  const session = await getFreshSession()
  if (!session || !staffHasPermission(session.roles, "attendance:read")) return <ForbiddenScreen />

  // Teachers are limited to their own classes (homeroom + subject assignments)
  let classes: { id: string; name: string; nameAr: string }[]
  if (session.roles.includes("TEACHER") && !session.roles.includes("SCHOOL_ADMIN")) {
    const employee = await db.employee.findUnique({ where: { userId: session.sub } })
    classes = employee
      ? await db.classRoom
          .findMany({
            where: {
              isActive: true,
              OR: [{ homeroomTeacherId: employee.id }, { classSubjects: { some: { teacherId: employee.id } } }],
            },
            orderBy: [{ gradeLevel: { level: "asc" } }, { section: "asc" }],
          })
          .then((cs) => cs.map((c) => ({ id: c.id, name: c.name, nameAr: c.nameAr })))
      : []
  } else {
    classes = await db.classRoom
      .findMany({ where: { isActive: true }, orderBy: [{ gradeLevel: { level: "asc" } }, { section: "asc" }] })
      .then((cs) => cs.map((c) => ({ id: c.id, name: c.name, nameAr: c.nameAr })))
  }

  return (
    <AttendanceClient
      classes={classes}
      canMark={hasPermission(session.perms, "attendance:mark")}
      canApprove={hasPermission(session.perms, "attendance:approve")}
      canExport={hasPermission(session.perms, "attendance:export")}
    />
  )
}
