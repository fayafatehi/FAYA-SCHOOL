import { Prisma } from "@prisma/client"

import { eventAudienceWhere } from "@/lib/events"
import { db } from "@/lib/prisma"
import { resolveRolePerms } from "@/lib/rbac"
import { buildIcsFeed, type IcsEventInput } from "@/lib/live"
import {
  hasPortalAdminRole,
  getTeacherEmployee,
  getStudentScope,
  getParentChildren,
} from "@/lib/portal"

const MINUTES = 60 * 1000

/**
 * GET /api/v1/calendar/feed.ics?token=… — private iCal subscription feed.
 *
 * No session auth: the calendar token IS the credential (clients like Google
 * Calendar / Apple Calendar / Outlook cannot hold a login cookie). An unknown
 * token yields a plain-text 404.
 *
 * Entries per viewer:
 *  - STUDENT: live sessions of courses attached to their class, school events,
 *    SCHEDULED exams of their class.
 *  - PARENT: the same, unioned over their children's classes.
 *  - TEACHER: sessions of courses they teach + school events.
 *  - Other staff (admin family): all school sessions + events.
 * "School events" are the ones for everyone or for the viewer's own group.
 */
export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("token")
  const user = token
    ? await db.user.findUnique({
        where: { calendarToken: token },
        select: { id: true, isActive: true, roles: { select: { role: { select: { key: true } } } } },
      })
    : null
  // S1: a closed account owns no calendar — its token answers 404 like any
  // unknown token. An account that kept the family side (S1a exception) still
  // works and gets today's roles from the database below.
  if (!user || !user.isActive) {
    return new Response("Invalid token", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } })
  }

  const roleKeys = user.roles.map((r) => r.role.key)
  const isStudent = roleKeys.includes("STUDENT")
  const isParent = roleKeys.includes("PARENT")

  // Classes relevant to a student/parent viewer (empty for staff).
  const classIds: string[] = []
  if (isStudent) {
    const scope = await getStudentScope(user.id)
    if (scope?.classRoomId) classIds.push(scope.classRoomId)
  } else if (isParent) {
    const children = await getParentChildren(user.id)
    for (const c of children) if (c.classRoomId) classIds.push(c.classRoomId)
  }

  const employee = roleKeys.includes("TEACHER") ? await getTeacherEmployee(user.id) : null

  // School-wide entries are keyed by school; resolve it from any known profile.
  const school = await db.school.findFirst()
  const schoolId = school?.id ?? null
  if (!schoolId) {
    return new Response("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//FAYA School//EN\r\nEND:VCALENDAR\r\n", {
      status: 200,
      headers: { "Content-Type": "text/calendar; charset=utf-8" },
    })
  }

  // Session scope: teacher → courses they teach; admin family → whole school;
  // student/parent → their classes; anyone else → none.
  const uniqueClassIds = [...new Set(classIds)]
  let sessionScope: Prisma.LiveSessionWhereInput = { id: "__none__" }
  if (isStudent || isParent) {
    if (uniqueClassIds.length > 0) sessionScope = { course: { classRoomId: { in: uniqueClassIds } } }
  } else if (employee) {
    sessionScope = { course: { teacherId: employee.id } }
  } else if (hasPortalAdminRole(roleKeys)) {
    sessionScope = {}
  }

  const [sessions, exams, events] = await Promise.all([
    db.liveSession.findMany({
      where: { schoolId, status: { not: "CANCELLED" }, ...sessionScope },
      orderBy: { scheduledAt: "asc" },
    }),
    uniqueClassIds.length > 0 && (isStudent || isParent)
      ? db.exam.findMany({
          where: { schoolId, status: "SCHEDULED", classRoomId: { in: uniqueClassIds } },
          orderBy: { examDate: "asc" },
        })
      : Promise.resolve([]),
    db.event.findMany({ where: { schoolId, ...eventAudienceWhere({ roles: roleKeys, perms: resolveRolePerms(roleKeys) }) }, orderBy: { startAt: "asc" } }),
  ])

  const items: IcsEventInput[] = [
    ...sessions.map((s) => ({
      title: s.title,
      description: s.joinUrl,
      location: s.provider,
      start: s.scheduledAt,
      end: new Date(s.scheduledAt.getTime() + s.durationMin * MINUTES),
    })),
    ...exams.map((e) => ({
      title: e.title,
      description: "Exam",
      start: e.examDate,
      end: new Date(e.examDate.getTime() + e.durationMin * MINUTES),
    })),
    ...events.map((e) => ({
      title: e.title,
      description: e.description,
      location: e.location,
      start: e.startAt,
      end: e.endAt ?? new Date(e.startAt.getTime() + 90 * MINUTES),
    })),
  ]

  const ics = buildIcsFeed(items, "FAYA School")
  return new Response(ics, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="faya-calendar.ics"`,
    },
  })
}
