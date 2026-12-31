// K5: a child's pickup list — every unblocked guardian is on it by default,
// and the school may add other people (name, phone, relation). Adding and
// removing a school-added person needs guardians:manage; reading it needs
// base student access. The driver's manifest shows the same list and the
// handover server checks the choice against it.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { studentAccess, staffHasPermission } from "@/lib/student-access"
import { z } from "zod"

/** GET /api/v1/transport/students/[id]/pickup-people */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const access = await studentAccess({ sub: g.session.sub, roles: g.session.roles }, "students:read")
    if (access.all === false && !access.studentIds.includes(id)) {
      return fail("NOT_FOUND", "Student not found", 404)
    }

    const student = await db.student.findUnique({
      where: { id },
      select: {
        id: true,
        fullName: true,
        guardians: { where: { accessBlocked: false }, select: { id: true, isPrimary: true, guardian: { select: { fullName: true, phone: true } } } },
        pickupPeople: { select: { id: true, name: true, phone: true, relation: true } },
      },
    })
    if (!student) return fail("NOT_FOUND", "Student not found", 404)

    return ok({
      studentId: student.id,
      studentName: student.fullName,
      guardians: student.guardians.map((l) => ({ pickupPersonId: l.id, name: l.guardian.fullName, phone: l.guardian.phone, isPrimary: l.isPrimary, kind: "GUARDIAN" as const })),
      added: student.pickupPeople.map((p) => ({ pickupPersonId: p.id, name: p.name, phone: p.phone, relation: p.relation, kind: "ADDED" as const })),
    })
  })
}

const addSchema = z.object({
  name: z.string().trim().min(2).max(80),
  phone: z.string().trim().min(5).max(40),
  relation: z.string().trim().min(2).max(40),
})

/** POST /api/v1/transport/students/[id]/pickup-people — add somebody. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    // Only guardian MANAGEMENT (a staff role) adds pickup people — a
    // teacher-parent's parent side never widens the list.
    if (!staffHasPermission(g.session.roles, "guardians:manage")) {
      return fail("FORBIDDEN", "Insufficient permissions", 403)
    }
    const { id } = await ctx.params

    const student = await db.student.findUnique({ where: { id }, select: { id: true, schoolId: true } })
    if (!student) return fail("NOT_FOUND", "Student not found", 404)

    const parsed = addSchema.safeParse(await req.json())
    if (!parsed.success) {
      return fail("VALIDATION_ERROR", "Invalid request data", 422, parsed.error.issues)
    }

    const person = await db.transportPickupPerson.create({
      data: {
        schoolId: student.schoolId,
        studentId: student.id,
        name: parsed.data.name,
        phone: parsed.data.phone,
        relation: parsed.data.relation,
        createdById: g.session.sub,
      },
      select: { id: true },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "TransportPickupPerson",
      entityId: person.id,
      meta: { studentId: student.id },
      ip: getClientIp(req),
    })

    return ok({ id: person.id }, 201)
  })
}
