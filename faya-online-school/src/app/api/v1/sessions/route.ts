import { z } from "zod"
import { Prisma } from "@prisma/client"

import { db } from "@/lib/prisma"
import { recordingConsentCounts } from "@/lib/consents"
import { guard, isGuardFailure, ok, fail, handle, parseListParams, listMeta } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { SESSION_PROVIDERS, safeJoinUrl } from "@/lib/live"
import { canManageLiveClass } from "@/lib/live-access"
import {
  PORTAL_ADMIN_ROLES,
  getTeacherEmployee,
  getStudentScope,
  getParentChildren,
} from "@/lib/portal"
import type { SessionPayload } from "@/lib/auth/session"

const ADMIN_ROLES = new Set<string>(PORTAL_ADMIN_ROLES)

type Viewer = "ADMIN" | "TEACHER" | "STUDENT" | "PARENT" | "OTHER"

function viewerKind(roles: string[]): Viewer {
  if (roles.some((r) => ADMIN_ROLES.has(r))) return "ADMIN"
  if (roles.includes("TEACHER")) return "TEACHER"
  if (roles.includes("STUDENT")) return "STUDENT"
  if (roles.includes("PARENT")) return "PARENT"
  return "OTHER"
}

/**
 * Permission gate with portal fallback (same shape as the courses routes).
 * STUDENT/PARENT do not hold "live:read" in rbac.ts, so when the permission
 * check denies but the session is a STUDENT, PARENT or admin-family user we
 * proceed with scoped portal logic; any other denied role gets the guard's
 * response.
 */
async function portalAccess(req: Request, permission: string) {
  const g = await guard(req, permission)
  if (!isGuardFailure(g)) return { ok: true as const, session: g.session }
  const s = await guard(req)
  if (isGuardFailure(s)) return { ok: false as const, response: g.response }
  const roles = s.session.roles
  if (!roles.includes("STUDENT") && !roles.includes("PARENT") && !roles.some((r) => ADMIN_ROLES.has(r))) {
    return { ok: false as const, response: g.response }
  }
  return { ok: true as const, session: s.session }
}

/** Role-scoped session visibility: admins all, teachers own courses, students/parents their classes. */
async function scopeWhere(session: SessionPayload): Promise<Prisma.LiveSessionWhereInput | null> {
  const kind = viewerKind(session.roles)
  if (kind === "ADMIN") return {}
  if (kind === "TEACHER") {
    const employee = await getTeacherEmployee(session.sub)
    if (!employee) return null
    return { course: { teacherId: employee.id } }
  }
  if (kind === "STUDENT") {
    const scope = await getStudentScope(session.sub)
    if (!scope?.classRoomId) return { id: "__none__" }
    return { course: { classRoomId: scope.classRoomId } }
  }
  if (kind === "PARENT") {
    const children = await getParentChildren(session.sub)
    const classIds = [...new Set(children.map((c) => c.classRoomId).filter((v): v is string => !!v))]
    if (classIds.length === 0) return { id: "__none__" }
    return { course: { classRoomId: { in: classIds } } }
  }
  return null
}

const createSchema = z.object({
  courseId: z.string().min(1),
  title: z.string().trim().min(2).max(120),
  titleAr: z.string().trim().max(120).optional(),
  provider: z.enum(SESSION_PROVIDERS),
  joinUrl: z.string().url().optional(),
  scheduledAt: z.coerce.date(),
  durationMin: z.number().int().min(15).max(240).default(45),
  notes: z.string().trim().max(500).optional(),
})

/** GET /api/v1/sessions?courseId&status&upcoming=1 — role-scoped live session list. */
export async function GET(req: Request) {
  return handle(async () => {
    const access = await portalAccess(req, "live:read")
    if (!access.ok) return access.response
    const session: SessionPayload = access.session

    const kind = viewerKind(session.roles)
    if (kind === "OTHER") return fail("FORBIDDEN", "Insufficient permissions", 403)
    const scope = await scopeWhere(session)
    if (!scope) return fail("FORBIDDEN", "No employee profile linked", 403)

    const url = new URL(req.url)
    const p = parseListParams(url)
    const courseId = url.searchParams.get("courseId") ?? undefined
    const status = url.searchParams.get("status") ?? undefined
    const upcoming = url.searchParams.get("upcoming") === "1"

    const where: Prisma.LiveSessionWhereInput = {
      AND: [
        scope,
        ...(courseId ? [{ courseId }] : []),
        ...(status ? [{ status }] : []),
        ...(upcoming ? [{ scheduledAt: { gte: new Date() } }, { status: { in: ["SCHEDULED", "LIVE"] } }] : []),
      ],
    }

    const [total, rows] = await Promise.all([
      db.liveSession.count({ where }),
      db.liveSession.findMany({
        where,
        orderBy: { scheduledAt: "desc" },
        skip: p.skip,
        take: p.take,
        include: { course: { select: { id: true, title: true, titleAr: true } } },
      }),
    ])

    return ok({
      meta: listMeta(total, p),
      items: rows.map((s) => ({
        id: s.id,
        courseId: s.courseId,
        title: s.title,
        titleAr: s.titleAr,
        provider: s.provider,
        joinUrl: s.joinUrl,
        scheduledAt: s.scheduledAt,
        durationMin: s.durationMin,
        status: s.status,
        notes: s.notes,
        course: { id: s.course.id, title: s.course.title, titleAr: s.course.titleAr },
      })),
    })
  })
}

/** POST /api/v1/sessions — schedule a live session (live:manage). */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "live:manage")
    if (isGuardFailure(g)) return g.response

    const body = createSchema.parse(await req.json())

    const course = await db.course.findUnique({ where: { id: body.courseId } })
    if (!course) return fail("NOT_FOUND", "Course not found", 404)

    if (!(await canManageLiveClass(g.session, course))) {
      return fail("FORBIDDEN", "Only the course's teacher or an administrator can do this", 403)
    }

    // Jitsi classes get a random room; other providers need a URL.
    const joinUrl = safeJoinUrl(body.provider, body.joinUrl)
    if (!joinUrl) return fail("VALIDATION_ERROR", "joinUrl is required for this provider", 422)

    const school = await db.school.findFirst()
    if (!school) return fail("NOT_FOUND", "School not configured", 500)

    const created = await db.liveSession.create({
      data: {
        schoolId: school.id,
        courseId: body.courseId,
        title: body.title,
        titleAr: body.titleAr || null,
        provider: body.provider,
        joinUrl,
        scheduledAt: body.scheduledAt,
        durationMin: body.durationMin,
        notes: body.notes || null,
        status: "SCHEDULED",
        createdById: g.session.sub,
      },
    })

    // K2: the teacher sees how many of the class's students hold no recording
    // consent (recording itself is not built yet — this is the number).
    const classStudents = await db.student.findMany({
      where: { currentClassRoomId: course.classRoomId, status: "ACTIVE" },
      select: { id: true },
    })
    const recordingConsent = await recordingConsentCounts(classStudents.map((s) => s.id))

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "LiveSession",
      entityId: created.id,
      meta: { courseId: body.courseId, provider: body.provider, scheduledAt: body.scheduledAt },
      ip: getClientIp(req),
    })

    return ok({ id: created.id, recordingConsent }, 201)
  })
}
