import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const createSchema = z.object({
  name: z.string().trim().min(4).max(20),
  nameAr: z.string().trim().max(20).optional().or(z.literal("")),
  startDate: z.string(),
  endDate: z.string(),
  isActive: z.boolean().default(false),
})

export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "academic:read")
    if (isGuardFailure(g)) return g.response

    const years = await db.academicYear.findMany({
      orderBy: { startDate: "desc" },
      include: { terms: { orderBy: { startDate: "asc" } }, _count: { select: { classes: true } } },
    })
    return ok(years)
  })
}

export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "academic:manage")
    if (isGuardFailure(g)) return g.response

    const body = createSchema.parse(await req.json())
    const school = await db.school.findFirst()
    if (!school) return ok(null, 500)

    if (body.isActive) {
      await db.academicYear.updateMany({ data: { isActive: false } })
    }
    const year = await db.academicYear.create({
      data: {
        schoolId: school.id,
        name: body.name,
        nameAr: body.nameAr || body.name,
        startDate: new Date(body.startDate),
        endDate: new Date(body.endDate),
        isActive: body.isActive,
      },
    })

    await logAudit({ userId: g.session.sub, action: "CREATE", entity: "AcademicYear", entityId: year.id, meta: { name: body.name }, ip: getClientIp(req) })
    return ok({ id: year.id }, 201)
  })
}
