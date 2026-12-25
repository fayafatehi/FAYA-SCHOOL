// C5 — ONE access helper for every portfolio surface: the list, the item,
// the comments and the file. The rules:
//   - Student: read their own shelf, add work, and change/delete only what
//     they added themselves.
//   - Approved guardians: read (ownStudentIds from student-access).
//   - Teachers of the student's CURRENT class: read, add, comment — and
//     change/delete only what they added themselves.
//   - hasPortalAdminRole: read, comment, delete (any item).
//   - Everyone else: nothing — also when they hold students:read (an
//     accountant, a librarian, an admissions officer are refused).

import { db } from "@/lib/prisma"
import { getTeacherClassRoomIds, hasPortalAdminRole } from "@/lib/portal"
import { ownStudentIds } from "@/lib/student-access"

export interface PortfolioRights {
  /** false → the caller answers 403. */
  allowed: boolean
  canRead: boolean
  /** Create new items (student self, teacher of the current class). */
  canAdd: boolean
  /** Comment on items (teacher of the current class, portal admins). */
  canComment: boolean
  /** Delete any item (portal admins only). */
  canDeleteAny: boolean
  /** Change/delete THAT item: its creator, for students and teachers; a
   * portal admin deletes any item but never edits one. */
  canModifyItem: (createdById: string) => boolean
}

const DENIED: PortfolioRights = {
  allowed: false,
  canRead: false,
  canAdd: false,
  canComment: false,
  canDeleteAny: false,
  canModifyItem: () => false,
}

export async function portfolioRights(
  session: { sub: string; roles: string[] },
  studentId: string
): Promise<PortfolioRights> {
  const student = await db.student.findUnique({
    where: { id: studentId },
    select: { userId: true, currentClassRoomId: true },
  })
  // A missing student is nobody's portfolio — the caller answers 404 for its
  // own existence check; refused here for any other caller.
  if (!student) return DENIED

  const mine = (canRead: boolean, canAdd: boolean, canComment: boolean, canDeleteAny: boolean): PortfolioRights => ({
    allowed: true,
    canRead,
    canAdd,
    canComment,
    canDeleteAny,
    canModifyItem: (createdById: string) => createdById === session.sub,
  })

  // Portal admins: read, comment, delete — never edit, never add.
  if (hasPortalAdminRole(session.roles)) {
    return {
      allowed: true,
      canRead: true,
      canAdd: false,
      canComment: true,
      canDeleteAny: true,
      canModifyItem: () => false,
    }
  }

  // The student themselves.
  if (session.roles.includes("STUDENT") && student.userId === session.sub) {
    return mine(true, true, false, false)
  }

  // Teachers of the student's current class.
  if (session.roles.includes("TEACHER")) {
    const employee = await db.employee.findUnique({ where: { userId: session.sub }, select: { id: true } })
    if (employee && student.currentClassRoomId) {
      const myClasses = await getTeacherClassRoomIds(employee.id)
      if (myClasses.includes(student.currentClassRoomId)) {
        return mine(true, true, true, false)
      }
    }
  }

  // Approved guardians: read only.
  if (session.roles.includes("PARENT")) {
    const own = await ownStudentIds(session)
    if (own.includes(studentId)) {
      return mine(true, false, false, false)
    }
  }

  // Everyone else — including staff who merely hold students:read.
  return DENIED
}
