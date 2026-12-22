// Allowed message recipients per session role (Phase 5 messaging policy).
// TEACHER -> parents + students of their classes; PARENT/STUDENT -> teachers of
// their classes; admin-family roles -> all profiled users (cap 200); other
// staff roles get an empty list.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, handle } from "@/lib/api"
import {
  hasPortalAdminRole,
  getTeacherEmployee,
  getTeacherClassRoomIds,
  getStudentScope,
  getParentChildren,
} from "@/lib/portal"

interface Contact {
  id: string
  name: string
  role: "TEACHER" | "PARENT" | "STUDENT"
}

/** GET /api/v1/messages/contacts */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "dashboard:read")
    if (isGuardFailure(g)) return g.response

    const roles = g.session.roles
    const contacts: Contact[] = []
    const seen = new Set<string>()
    const push = (id: string, name: string, role: Contact["role"]) => {
      const key = `${role}:${id}`
      if (!seen.has(key)) {
        seen.add(key)
        contacts.push({ id, name, role })
      }
    }

    if (roles.includes("TEACHER")) {
      const employee = await getTeacherEmployee(g.session.sub)
      if (employee) {
        const classIds = await getTeacherClassRoomIds(employee.id)
        if (classIds.length > 0) {
          // Parents of students enrolled in my classes (guardian must have a user account).
          const links = await db.studentGuardian.findMany({
            where: {
              student: { enrollments: { some: { classRoomId: { in: classIds }, status: "ACTIVE" } } },
              guardian: { userId: { not: null } },
            },
            include: { guardian: { include: { user: { select: { fullName: true } } } } },
          })
          for (const link of links) {
            if (link.guardian.userId) {
              push(link.guardian.userId, link.guardian.user?.fullName ?? link.guardian.fullName, "PARENT")
            }
          }
          // Students of my classes with their own user accounts.
          const students = await db.student.findMany({
            where: {
              enrollments: { some: { classRoomId: { in: classIds }, status: "ACTIVE" } },
              userId: { not: null },
            },
            include: { user: { select: { fullName: true } } },
          })
          for (const s of students) {
            if (s.userId) push(s.userId, s.user?.fullName ?? s.fullName, "STUDENT")
          }
        }
      }
    } else if (roles.includes("PARENT")) {
      const children = await getParentChildren(g.session.sub)
      const classIds = [...new Set(children.map((c) => c.classRoomId).filter((id): id is string => Boolean(id)))]
      if (classIds.length > 0) {
        // Teachers of my children's classes (homeroom or subject teacher).
        const teachers = await db.employee.findMany({
          where: {
            userId: { not: null },
            OR: [
              { homeroomClasses: { some: { id: { in: classIds } } } },
              { classSubjects: { some: { classRoomId: { in: classIds } } } },
            ],
          },
          include: { user: { select: { fullName: true } } },
          orderBy: { fullName: "asc" },
        })
        for (const t of teachers) {
          if (t.userId) push(t.userId, t.fullName, "TEACHER")
        }
      }
    } else if (roles.includes("STUDENT")) {
      const scope = await getStudentScope(g.session.sub)
      if (scope?.classRoomId) {
        const teachers = await db.employee.findMany({
          where: {
            userId: { not: null },
            OR: [
              { homeroomClasses: { some: { id: scope.classRoomId } } },
              { classSubjects: { some: { classRoomId: scope.classRoomId } } },
            ],
          },
          include: { user: { select: { fullName: true } } },
          orderBy: { fullName: "asc" },
        })
        for (const t of teachers) {
          if (t.userId) push(t.userId, t.fullName, "TEACHER")
        }
      }
    } else if (hasPortalAdminRole(roles)) {
      // Admin-family only: all profiled active users. Other staff roles
      // (LIBRARIAN, IT_SUPPORT, ACCOUNTANT, HR_MANAGER, …) get no contacts.
      const [teachers, parents, students] = await Promise.all([
        db.employee.findMany({
          where: { userId: { not: null }, isTeacher: true, user: { isActive: true } },
          include: { user: { select: { fullName: true } } },
          orderBy: { fullName: "asc" },
          take: 80,
        }),
        db.guardian.findMany({
          where: { userId: { not: null }, user: { isActive: true } },
          include: { user: { select: { fullName: true } } },
          orderBy: { fullName: "asc" },
          take: 80,
        }),
        db.student.findMany({
          where: { userId: { not: null }, user: { isActive: true } },
          include: { user: { select: { fullName: true } } },
          orderBy: { fullName: "asc" },
          take: 80,
        }),
      ])
      for (const t of teachers) if (t.userId) push(t.userId, t.fullName, "TEACHER")
      for (const p of parents) if (p.userId) push(p.userId, p.user?.fullName ?? p.fullName, "PARENT")
      for (const s of students) if (s.userId) push(s.userId, s.user?.fullName ?? s.fullName, "STUDENT")
    }

    return ok({ items: contacts.slice(0, 200) })
  })
}
