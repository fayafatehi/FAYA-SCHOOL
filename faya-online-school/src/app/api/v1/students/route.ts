import { z } from "zod"
import type { Prisma } from "@prisma/client"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle, parseListParams, listMeta } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { nextReference } from "@/lib/seq"
import { dateString } from "@/lib/validation"
import { studentAccess, studentIdFilter } from "@/lib/student-access"
import { hasPermission } from "@/lib/rbac"

const createSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  fullNameAr: z.string().trim().max(120).optional().or(z.literal("")),
  gender: z.enum(["MALE", "FEMALE"]),
  dateOfBirth: dateString,
  nationality: z.string().trim().max(60).optional().or(z.literal("")),
  address: z.string().trim().max(200).optional().or(z.literal("")),
  bloodType: z.string().trim().max(5).optional().or(z.literal("")),
  medicalNotes: z.string().trim().max(500).optional().or(z.literal("")),
  status: z.enum(["ACTIVE", "APPLICANT", "GRADUATED", "SUSPENDED", "WITHDRAWN"]).default("ACTIVE"),
  classRoomId: z.string().optional().or(z.literal("")),
  guardianName: z.string().trim().max(120).optional().or(z.literal("")),
  guardianPhone: z.string().trim().max(30).optional().or(z.literal("")),
})

export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "students:read")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const p = parseListParams(url)
    const classId = url.searchParams.get("classId") ?? ""
    const status = url.searchParams.get("status") ?? ""

    // Scope the list to the school (single-school deployment, as in admissions).
    const school = await db.school.findFirst()
    if (!school) return fail("NOT_FOUND", "School not configured", 500)

    // Parents hold students:read for the guardian portal: own children only.
    const access = await studentAccess(g.session, "students:read")

    const where: Prisma.StudentWhereInput = {
      schoolId: school.id,
      id: studentIdFilter(access),
      status: status ? status : undefined,
      currentClassRoomId: classId ? classId : undefined,
      OR: p.search
        ? [
            { fullName: { contains: p.search } },
            { fullNameAr: { contains: p.search } },
            { studentNo: { contains: p.search } },
          ]
        : undefined,
    }

    const [total, rows] = await Promise.all([
      db.student.count({ where }),
      db.student.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: p.skip,
        take: p.take,
        include: {
          currentClass: { include: { gradeLevel: true } },
          guardians: { include: { guardian: true }, where: { isPrimary: true } },
        },
      }),
    ])

    // S4: the guardian contact rides along only for guardians:read, or for a
    // finance viewer who needs the main guardian's phone for billing. The
    // photo rides along for everyone (library and transport screens need it).
    const canReadGuardians = hasPermission(g.session.perms, "guardians:read")
    const financeContact = hasPermission(g.session.perms, "finance:read") || hasPermission(g.session.perms, "finance:manage")

    return ok({
      meta: listMeta(total, p),
      items: rows.map((s) => ({
        id: s.id,
        studentNo: s.studentNo,
        fullName: s.fullName,
        fullNameAr: s.fullNameAr,
        gender: s.gender,
        status: s.status,
        className: s.currentClass?.name ?? null,
        gradeLevel: s.currentClass?.gradeLevel.level ?? null,
        photoUrl: s.photoUrl,
        guardianPhone: canReadGuardians || financeContact ? (s.guardians[0]?.guardian.phone ?? null) : null,
        createdAt: s.createdAt,
      })),
    })
  })
}

export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "students:create")
    if (isGuardFailure(g)) return g.response

    const body = createSchema.parse(await req.json())

    const school = await db.school.findFirst()
    if (!school) return ok(null, 500)

    const student = await nextReference(async () => {
      // Sequential student number: FAYA-STU-0041, regenerated on each retry.
      const count = await db.student.count()
      const studentNo = `FAYA-STU-${String(count + 1).padStart(4, "0")}`
      return db.student.create({
        data: {
          schoolId: school.id,
          studentNo,
          fullName: body.fullName,
          fullNameAr: body.fullNameAr || null,
          gender: body.gender,
          dateOfBirth: new Date(body.dateOfBirth),
          nationality: body.nationality || null,
          address: body.address || null,
          bloodType: body.bloodType || null,
          medicalNotes: body.medicalNotes || null,
          status: body.status,
          enrolledAt: new Date(),
          currentClassRoomId: body.classRoomId || null,
          ...(body.guardianName && body.guardianPhone
            ? {
                guardians: {
                  create: {
                    isPrimary: true,
                    guardian: {
                      create: {
                        fullName: body.guardianName,
                        phone: body.guardianPhone,
                        relationship: "FATHER",
                      },
                    },
                  },
                },
              }
            : {}),
        },
        include: { currentClass: true },
      })
    })

    if (body.classRoomId) {
      const activeYear = await db.academicYear.findFirst({ where: { isActive: true } })
      if (activeYear) {
        await db.enrollment.create({
          data: { studentId: student.id, classRoomId: body.classRoomId, academicYearId: activeYear.id },
        })
      }
    }

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "Student",
      entityId: student.id,
      meta: { studentNo: student.studentNo },
      ip: getClientIp(req),
    })

    return ok({ id: student.id, studentNo: student.studentNo }, 201)
  })
}
