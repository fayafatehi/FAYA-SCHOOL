import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const createSchema = z.object({
  gradeLevelId: z.string(),
  section: z.string().trim().min(1).max(5),
  capacity: z.number().int().min(5).max(60).default(30),
  homeroomTeacherId: z.string().optional().or(z.literal("")),
})

export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "classes:read")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const yearId = url.searchParams.get("yearId") ?? undefined
    const activeYear = await db.academicYear.findFirst({ where: { isActive: true } })

    const classes = await db.classRoom.findMany({
      where: { academicYearId: yearId ?? activeYear?.id },
      orderBy: [{ gradeLevel: { level: "asc" } }, { section: "asc" }],
      include: {
        gradeLevel: true,
        homeroomTeacher: { select: { id: true, fullName: true, fullNameAr: true } },
        classSubjects: { include: { subject: true, teacher: { select: { id: true, fullName: true, fullNameAr: true } } }, orderBy: { subjectId: "asc" } },
        timetable: { include: { classSubject: { include: { subject: true } } }, orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }] },
        _count: { select: { enrollments: { where: { status: "ACTIVE" } } } },
      },
    })
    return ok(classes)
  })
}

export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "classes:manage")
    if (isGuardFailure(g)) return g.response

    const body = createSchema.parse(await req.json())
    const school = await db.school.findFirst()
    const activeYear = await db.academicYear.findFirst({ where: { isActive: true } })
    if (!school || !activeYear) return ok(null, 500)

    const gradeLevel = await db.gradeLevel.findUnique({ where: { id: body.gradeLevelId } })
    if (!gradeLevel) return ok(null, 422)

    // T2: two classes with the same grade, section and year answer 409
    // DUPLICATE. Classes that are already double in the data stay as they
    // are — there is no unique index, the check happens here.
    const duplicate = await db.classRoom.findFirst({
      where: { academicYearId: activeYear.id, gradeLevelId: body.gradeLevelId, section: body.section },
      select: { id: true },
    })
    if (duplicate) {
      return fail("DUPLICATE", "A class with this grade, section and year already exists", 409)
    }

    const cls = await db.classRoom.create({
      data: {
        schoolId: school.id,
        academicYearId: activeYear.id,
        gradeLevelId: body.gradeLevelId,
        name: `Grade ${gradeLevel.level} - ${body.section}`,
        nameAr: `الصف ${gradeLevel.level} - ${body.section}`,
        section: body.section,
        capacity: body.capacity,
        homeroomTeacherId: body.homeroomTeacherId || null,
      },
    })
    await logAudit({ userId: g.session.sub, action: "CREATE", entity: "ClassRoom", entityId: cls.id, meta: { name: cls.name }, ip: getClientIp(req) })
    return ok({ id: cls.id, name: cls.name }, 201)
  })
}

const updateSchema = z.object({
  id: z.string(),
  capacity: z.number().int().min(5).max(60).optional(),
  homeroomTeacherId: z.string().optional().or(z.literal("")),
  isActive: z.boolean().optional(),
})

export async function PUT(req: Request) {
  return handle(async () => {
    const g = await guard(req, "classes:manage")
    if (isGuardFailure(g)) return g.response
    const body = updateSchema.parse(await req.json())
    const { id, ...rest } = body
    const data: Record<string, unknown> = {}
    if (rest.capacity !== undefined) data.capacity = rest.capacity
    if (rest.homeroomTeacherId !== undefined) data.homeroomTeacherId = rest.homeroomTeacherId || null
    if (rest.isActive !== undefined) data.isActive = rest.isActive
    await db.classRoom.update({ where: { id }, data })
    await logAudit({ userId: g.session.sub, action: "UPDATE", entity: "ClassRoom", entityId: id, ip: getClientIp(req) })
    return ok({ id })
  })
}

export async function DELETE(req: Request) {
  return handle(async () => {
    const g = await guard(req, "classes:manage")
    if (isGuardFailure(g)) return g.response
    const url = new URL(req.url)
    const id = url.searchParams.get("id")
    if (!id) return ok(null, 422)

    const cls = await db.classRoom.findUnique({ where: { id }, include: { _count: { select: { enrollments: { where: { status: "ACTIVE" } } } } } })
    if (!cls) return ok(null, 404)
    if (cls._count.enrollments > 0) {
      await db.classRoom.update({ where: { id }, data: { isActive: false } })
      await logAudit({ userId: g.session.sub, action: "UPDATE", entity: "ClassRoom", entityId: id, meta: { deactivated: true }, ip: getClientIp(req) })
      return ok({ id, deactivated: true })
    }
    await db.classRoom.delete({ where: { id } })
    await logAudit({ userId: g.session.sub, action: "DELETE", entity: "ClassRoom", entityId: id, ip: getClientIp(req) })
    return ok({ id })
  })
}
