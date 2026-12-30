import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { canReadStudent, studentAccess } from "@/lib/student-access"

const createSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  severity: z.enum(["MINOR", "MODERATE", "SEVERE"]).default("MINOR"),
  category: z.enum(["DISRUPTION", "UNIFORM", "ABSENCE", "FIGHTING", "LATE", "ACADEMIC", "OTHER"]).default("OTHER"),
  description: z.string().trim().min(3).max(500),
  action: z.string().trim().max(300).optional().or(z.literal("")),
  parentNotified: z.boolean().default(false),
})

/** GET /api/v1/students/[id]/discipline — a student's disciplinary history. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "discipline:read")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const student = await db.student.findUnique({ where: { id }, select: { id: true } })
    if (!student) return fail("NOT_FOUND", "Student not found", 404)
    if (!canReadStudent(await studentAccess(g.session, "discipline:read"), id)) return fail("FORBIDDEN", "Not your child", 403)

    const rows = await db.disciplineRecord.findMany({
      where: { studentId: id },
      orderBy: { date: "desc" },
    })

    return ok({
      items: rows.map((r) => ({
        id: r.id,
        date: r.date,
        severity: r.severity,
        category: r.category,
        description: r.description,
        action: r.action,
        parentNotified: r.parentNotified,
      })),
    })
  })
}

/** POST /api/v1/students/[id]/discipline — report an incident (discipline:manage). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "discipline:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const student = await db.student.findUnique({ where: { id } })
    if (!student) return fail("NOT_FOUND", "Student not found", 404)
    // S6.6: writing follows the same access as reading (studentAccess).
    if (!canReadStudent(await studentAccess(g.session, "discipline:read"), id)) {
      return fail("FORBIDDEN", "Not your child", 403)
    }

    const body = createSchema.parse(await req.json())
    const record = await db.disciplineRecord.create({
      data: {
        schoolId: student.schoolId,
        studentId: id,
        date: new Date(`${body.date}T00:00:00`),
        severity: body.severity,
        category: body.category,
        description: body.description,
        action: body.action || null,
        parentNotified: body.parentNotified,
        reportedById: g.session.sub,
      },
    })

    // Notify guardians of moderate/severe incidents that are flagged.
    if (body.parentNotified) {
      const guardianUsers = await db.studentGuardian.findMany({
        // S2: no discipline notice about this child to a blocked guardian.
        where: { studentId: id, accessBlocked: false },
        include: { guardian: { include: { user: true } } },
      })
      const notifications = guardianUsers
        .filter((l) => l.guardian.user)
        .map((l) => ({
          userId: l.guardian.user!.id,
          title: "Discipline notice",
          titleAr: "إشعار سلوكي",
          body: `A discipline record was added for ${student.fullName}.`,
          bodyAr: `تمت إضافة سجل سلوكي للطالب ${student.fullNameAr ?? student.fullName}.`,
          type: "WARNING",
          link: `/portal`,
        }))
      if (notifications.length > 0) {
        await db.notification.createMany({ data: notifications })
      }
    }

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "DisciplineRecord",
      entityId: record.id,
      meta: { studentId: id, severity: body.severity, category: body.category },
      ip: getClientIp(req),
    })

    return ok({ id: record.id }, 201)
  })
}
