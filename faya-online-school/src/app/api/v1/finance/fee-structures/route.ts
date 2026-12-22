import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const createSchema = z.object({
  academicYearId: z.string().min(1),
  gradeLevelId: z.string().min(1),
  feeTypeId: z.string().min(1),
  amount: z.number().min(0).max(10000000),
})

/** GET /api/v1/finance/fee-structures — list with related names and filters. */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "finance:read")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const academicYearId = url.searchParams.get("academicYearId") ?? undefined
    const gradeLevelId = url.searchParams.get("gradeLevelId") ?? undefined
    const active = url.searchParams.get("active")

    const rows = await db.feeStructure.findMany({
      where: {
        academicYearId: academicYearId || undefined,
        gradeLevelId: gradeLevelId || undefined,
        isActive: !active ? undefined : active === "true",
      },
      orderBy: [{ academicYearId: "desc" }, { gradeLevelId: "asc" }],
      include: {
        feeType: { select: { id: true, code: true, name: true, nameAr: true, frequency: true } },
        gradeLevel: { select: { id: true, name: true, nameAr: true } },
        academicYear: { select: { id: true, name: true, nameAr: true } },
      },
    })

    return ok({
      items: rows.map((s) => ({
        id: s.id,
        amount: s.amount,
        isActive: s.isActive,
        feeTypeId: s.feeTypeId,
        feeType: s.feeType,
        gradeLevelId: s.gradeLevelId,
        gradeLevel: s.gradeLevel,
        academicYearId: s.academicYearId,
        academicYear: s.academicYear,
      })),
    })
  })
}

/** POST /api/v1/finance/fee-structures — create one grade/year fee amount. */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "finance:manage")
    if (isGuardFailure(g)) return g.response

    const body = createSchema.parse(await req.json())
    const school = await db.school.findFirst()
    if (!school) return fail("INTERNAL", "School not configured", 500)

    const academicYear = await db.academicYear.findUnique({ where: { id: body.academicYearId } })
    if (!academicYear) return fail("NOT_FOUND", "Academic year not found", 404)
    const gradeLevel = await db.gradeLevel.findUnique({ where: { id: body.gradeLevelId } })
    if (!gradeLevel) return fail("NOT_FOUND", "Grade level not found", 404)
    const feeType = await db.feeType.findUnique({ where: { id: body.feeTypeId } })
    if (!feeType) return fail("NOT_FOUND", "Fee type not found", 404)

    const structure = await db.feeStructure.create({
      data: {
        schoolId: school.id,
        academicYearId: body.academicYearId,
        gradeLevelId: body.gradeLevelId,
        feeTypeId: body.feeTypeId,
        amount: body.amount,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "FeeStructure",
      entityId: structure.id,
      meta: { feeTypeId: body.feeTypeId, gradeLevelId: body.gradeLevelId, academicYearId: body.academicYearId, amount: body.amount },
      ip: getClientIp(req),
    })

    return ok({ id: structure.id }, 201)
  })
}
