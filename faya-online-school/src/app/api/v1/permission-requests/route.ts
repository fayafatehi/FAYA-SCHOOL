// Parent permission requests (early pickup / leave / visitor / other).
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { getParentChildren, isChildOfParent, isPermissionRequestType, PERMISSION_REQUEST_DECIDER_ROLES } from "@/lib/portal"

const createSchema = z.object({
  studentId: z.string().min(1),
  type: z.string().refine(isPermissionRequestType, "Invalid permission request type"),
  details: z.string().trim().max(1000).optional().or(z.literal("")),
})

/** GET /api/v1/permission-requests?status= — parent: own requests; students:update holders: all. */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "dashboard:read")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const status = url.searchParams.get("status") || ""

    // Same conceptual set as the PATCH guard on /permission-requests/[id]: the
    // roles holding "students:update" in rbac.ts (SUPER_ADMIN, SCHOOL_ADMIN,
    // ADMISSION_OFFICER). Computed from rbac.ts so both stay in sync.
    const isAdmin = PERMISSION_REQUEST_DECIDER_ROLES.some((r) => g.session.roles.includes(r))
    const isParent = g.session.roles.includes("PARENT")
    if (!isAdmin && !isParent) {
      return fail("FORBIDDEN", "You are not allowed to view permission requests", 403)
    }

    const rows = await db.permissionRequest.findMany({
      where: {
        ...(isAdmin
          ? {}
          : {
              requestedById: g.session.sub,
              // S2: a blocked guardian gets nothing about that child — also
              // not the permission requests they made for them earlier.
              student: {
                guardians: { none: { accessBlocked: true, guardian: { userId: g.session.sub } } },
              },
            }),
        status: status || undefined,
      },
      orderBy: { createdAt: "desc" },
      take: 200,
      include: {
        student: {
          select: { id: true, fullName: true, fullNameAr: true, currentClass: { select: { name: true } } },
        },
        requester: { select: { id: true, fullName: true } },
        decider: { select: { fullName: true } },
      },
    })

    return ok({
      items: rows.map((r) => ({
        id: r.id,
        type: r.type,
        details: r.details,
        status: r.status,
        decisionNote: r.decisionNote,
        decidedAt: r.decidedAt,
        student: {
          id: r.student.id,
          fullName: r.student.fullName,
          fullNameAr: r.student.fullNameAr,
          className: r.student.currentClass?.name ?? null,
        },
        requester: { id: r.requester.id, name: r.requester.fullName },
        decidedBy: r.decider ? { name: r.decider.fullName } : null,
        createdAt: r.createdAt,
      })),
    })
  })
}

/** POST /api/v1/permission-requests — PARENT only, for their own children. */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "dashboard:read")
    if (isGuardFailure(g)) return g.response
    if (!g.session.roles.includes("PARENT")) {
      return fail("FORBIDDEN", "Only parents can submit permission requests", 403)
    }

    const body = createSchema.parse(await req.json())

    const children = await getParentChildren(g.session.sub)
    if (!isChildOfParent(children, body.studentId)) {
      return fail("FORBIDDEN", "Student is not your child", 403)
    }

    const student = await db.student.findUnique({
      where: { id: body.studentId },
      select: { id: true, schoolId: true },
    })
    if (!student) return fail("NOT_FOUND", "Student not found", 404)

    const request = await db.permissionRequest.create({
      data: {
        schoolId: student.schoolId,
        studentId: student.id,
        requestedById: g.session.sub,
        type: body.type,
        details: body.details || null,
        status: "PENDING",
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "PermissionRequest",
      entityId: request.id,
      meta: { studentId: student.id, type: body.type },
      ip: getClientIp(req),
    })

    return ok({ id: request.id }, 201)
  })
}
