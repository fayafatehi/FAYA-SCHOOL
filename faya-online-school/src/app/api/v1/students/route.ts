import { z } from "zod"
import type { Prisma } from "@prisma/client"

import { db } from "@/lib/prisma"
import { putChildInClass, ClassFullError, ClassNotAvailableError } from "@/lib/class-seats"
import { nameColumnsOf, searchNameFilter, searchNameOnly } from "@/lib/name-search"
import { nextStudentNo } from "@/lib/next-number"
import { guard, isGuardFailure, ok, fail, handle, parseListParams, listMeta } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { nextReference } from "@/lib/seq"
import { dateString } from "@/lib/validation"
import { ownStudentIds, staffHasPermission, studentAccess, studentIdFilter } from "@/lib/student-access"

const createSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  fullNameAr: z.string().trim().max(120).optional().or(z.literal("")),
  // T1: the Arabic name in parts — first and family required together with
  // the parts; the server builds fullNameAr from them.
  firstNameAr: z.string().trim().max(60).optional().or(z.literal("")),
  fatherNameAr: z.string().trim().max(60).optional().or(z.literal("")),
  grandfatherNameAr: z.string().trim().max(60).optional().or(z.literal("")),
  familyNameAr: z.string().trim().max(60).optional().or(z.literal("")),
  gender: z.enum(["MALE", "FEMALE"]),
  dateOfBirth: dateString,
  nationality: z.string().trim().max(60).optional().or(z.literal("")),
  address: z.string().trim().max(200).optional().or(z.literal("")),
  bloodType: z.string().trim().max(5).optional().or(z.literal("")),
  medicalNotes: z.string().trim().max(500).optional().or(z.literal("")),
  status: z.enum(["ACTIVE", "APPLICANT", "GRADUATED", "SUSPENDED", "WITHDRAWN"]).default("ACTIVE"),
  classRoomId: z.string().optional().or(z.literal("")),
  // T2: somebody with classes:manage may fill the last seat over capacity,
  // after the screen asked.
  overCapacity: z.boolean().optional(),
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
            ...(searchNameFilter(p.search) ? [searchNameFilter(p.search)!] : []),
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
    // finance viewer who needs the main guardian's phone for billing.
    // S6.4: the finance viewer's decision looks at the STAFF roles only — a
    // teacher who is also a parent must not receive every guardian's phone
    // through the PARENT role. A PARENT keeps the phone for their OWN child's
    // rows (their list is scoped to their children already); a STUDENT never
    // saw it and still does not.
    const canReadGuardians = staffHasPermission(g.session.roles, "guardians:read")
    const financeContact = staffHasPermission(g.session.roles, "finance:read") || staffHasPermission(g.session.roles, "finance:manage")
    const familyOwnIds = g.session.roles.includes("PARENT") ? await ownStudentIds(g.session) : []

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
        guardianPhone: canReadGuardians || financeContact || familyOwnIds.includes(s.id) ? (s.guardians[0]?.guardian.phone ?? null) : null,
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

    // T1: one function for all the name columns (parts + fullNameAr +
    // searchName); with parts given, first and family are required and the
    // full Arabic name is built from them.
    let names: ReturnType<typeof nameColumnsOf>
    try {
      names = nameColumnsOf({
        fullName: body.fullName,
        fullNameAr: body.fullNameAr || null,
        firstNameAr: body.firstNameAr || null,
        fatherNameAr: body.fatherNameAr || null,
        grandfatherNameAr: body.grandfatherNameAr || null,
        familyNameAr: body.familyNameAr || null,
      })
    } catch (err) {
      return fail("VALIDATION_ERROR", err instanceof Error ? err.message : "Invalid name", 422)
    }

    let student
    try {
      student = await nextReference(async () => {
      // T2: the create AND the class placement happen in ONE Serializable
      // transaction — two people taking the last seat can never both get it.
      return db.$transaction(
        async (tx) => {
          // T1: the HIGHEST existing FAYA-STU-number plus one, as a number — a
          // school's own number ahead of the count can no longer break it.
          const studentNo = await nextStudentNo(tx)
          const created = await tx.student.create({
        data: {
          schoolId: school.id,
          studentNo,
          fullName: names.fullName!,
          fullNameAr: names.fullNameAr,
          firstNameAr: names.firstNameAr,
          fatherNameAr: names.fatherNameAr,
          grandfatherNameAr: names.grandfatherNameAr,
          familyNameAr: names.familyNameAr,
          searchName: names.searchName,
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
                        // body.guardianName is a required string, so fullName
                        // is always present here. Guardian carries searchName only.
                        ...searchNameOnly({ fullName: body.guardianName }),
                        phone: body.guardianPhone,
                        relationship: "FATHER",
                      },
                    },
                  },
                },
              }
            : {}),
        },
      })
          // T2: the class placement through the ONE function — the class must
          // exist, be active, belong to the year and have a free seat.
          if (body.classRoomId) {
            const year = await tx.academicYear.findFirst({ where: { isActive: true }, select: { id: true } })
            if (!year) throw new Error("NO_ACTIVE_YEAR")
            await putChildInClass(tx, { studentId: created.id, classRoomId: body.classRoomId, academicYearId: year.id, overCapacity: body.overCapacity })
          }
          return tx.student.findUniqueOrThrow({ where: { id: created.id }, include: { currentClass: true } })
        },
        { isolationLevel: "Serializable", maxWait: 10_000, timeout: 30_000 },
      )
    })
    } catch (err) {
      if (err instanceof ClassFullError) {
        return fail("CLASS_FULL", "The class is full", 409, { capacity: err.info.capacity, taken: err.info.taken })
      }
      if (err instanceof ClassNotAvailableError) {
        return fail("VALIDATION_ERROR", err.reason === "OTHER_YEAR" ? "The class belongs to another school year" : err.reason === "INACTIVE" ? "The class is not active" : "Class not found", 422)
      }
      if (err instanceof Error && err.message === "NO_ACTIVE_YEAR") {
        return fail("VALIDATION_ERROR", "No active school year — make one under Academic years first", 422)
      }
      throw err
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
