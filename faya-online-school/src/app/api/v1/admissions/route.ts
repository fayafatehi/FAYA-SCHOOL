import { z } from "zod"

import { db } from "@/lib/prisma"
import { freeSeatsOfGrade } from "@/lib/class-seats"
import { nameColumnsOf, searchNameFilter, numberTerms } from "@/lib/name-search"
import { nextApplicationNo } from "@/lib/next-number"
import { guard, isGuardFailure, ok, fail, handle, parseListParams, listMeta } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { rateLimit } from "@/lib/rate-limit"
import { nextReference } from "@/lib/seq"
import { dateString } from "@/lib/validation"

// Public application submission needs no auth; admin listing needs admissions:read.
const publicCreateSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  fullNameAr: z.string().trim().max(120).optional().or(z.literal("")),
  // T1: the Arabic name in parts — first and family required together with
  // the parts; the server builds fullNameAr from them.
  firstNameAr: z.string().trim().max(60).optional().or(z.literal("")),
  fatherNameAr: z.string().trim().max(60).optional().or(z.literal("")),
  grandfatherNameAr: z.string().trim().max(60).optional().or(z.literal("")),
  familyNameAr: z.string().trim().max(60).optional().or(z.literal("")),
  gender: z.enum(["MALE", "FEMALE"]),
  nationality: z.string().trim().max(60).optional().or(z.literal("")),
  targetGradeLevelId: z.string().optional().or(z.literal("")),
  // T2: an impossible date is a 422, not a crash.
  dateOfBirth: dateString,
  previousSchool: z.string().trim().max(120).optional().or(z.literal("")),
  parentName: z.string().trim().min(2).max(120),
  parentPhone: z.string().trim().min(5).max(30),
  parentEmail: z.string().trim().email().optional().or(z.literal("")),
  notes: z.string().trim().max(500).optional().or(z.literal("")),
})

/** GET /api/v1/admissions — pipeline list with status counters. */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "admissions:read")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const p = parseListParams(url, 12)
    const status = url.searchParams.get("status") ?? ""

    const where = {
      status: status || undefined,
      OR: p.search
        ? [
            { fullName: { contains: p.search } },
            { fullNameAr: { contains: p.search } },
            ...numberTerms(p.search).map((term) => ({ applicationNo: term })),
            { parentName: { contains: p.search } },
            ...numberTerms(p.search).map((term) => ({ parentPhone: term })),
            ...(searchNameFilter(p.search) ? [searchNameFilter(p.search)!] : []),
          ]
        : undefined,
    }

    const [total, rows, counts, grades] = await Promise.all([
      db.admissionApplication.count({ where }),
      db.admissionApplication.findMany({
        where,
        // T2: the waiting list reads in order of waitingSince; the rest by date.
        orderBy: status === "WAITING" ? { waitingSince: "asc" } : { createdAt: "desc" },
        skip: p.skip,
        take: p.take,
        include: { targetGradeLevel: true, student: { select: { id: true, studentNo: true } } },
      }),
      db.admissionApplication.groupBy({ by: ["status"], _count: { _all: true } }),
      // T2: free seats and the number waiting per grade, for the screen.
      db.gradeLevel.findMany({ select: { id: true, name: true, nameAr: true } }),
    ])

    const statusCounts: Record<string, number> = {}
    for (const c of counts) statusCounts[c.status] = c._count._all

    // T2: per-grade free seats (capacity − ACTIVE enrolments − APPROVED not
    // yet enrolled) and the number waiting — the server works them out.
    const gradeSeats = []
    for (const g of grades) {
      const seats = await freeSeatsOfGrade(db, g.id)
      const waiting = await db.admissionApplication.count({ where: { targetGradeLevelId: g.id, status: "WAITING" } })
      gradeSeats.push({ gradeLevelId: g.id, name: g.name, nameAr: g.nameAr, ...seats, waiting })
    }

    return ok({
      meta: listMeta(total, p),
      counts: statusCounts,
      gradeSeats,
      items: rows.map((a) => ({
        id: a.id,
        applicationNo: a.applicationNo,
        fullName: a.fullName,
        fullNameAr: a.fullNameAr,
        gender: a.gender,
        dateOfBirth: a.dateOfBirth,
        targetGradeLevel: a.targetGradeLevel ? { id: a.targetGradeLevel.id, name: a.targetGradeLevel.name, nameAr: a.targetGradeLevel.nameAr } : null,
        previousSchool: a.previousSchool,
        parentName: a.parentName,
        parentPhone: a.parentPhone,
        parentEmail: a.parentEmail,
        notes: a.notes,
        status: a.status,
        reviewNotes: a.reviewNotes,
        decidedAt: a.decidedAt,
        createdAt: a.createdAt,
        convertedStudent: a.student ? { id: a.student.id, studentNo: a.student.studentNo } : null,
      })),
    })
  })
}

/** POST /api/v1/admissions — PUBLIC form submission (rate limited per IP). */
export async function POST(req: Request) {
  return handle(async () => {
    const ip = getClientIp(req)
    const rl = rateLimit(`admissions:${ip}`, 5, 60 * 60 * 1000)
    if (!rl.allowed) {
      return fail("RATE_LIMITED", `Too many applications submitted. Try again in ${rl.retryAfterSec} seconds.`, 429)
    }

    const body = publicCreateSchema.parse(await req.json())
    const school = await db.school.findFirst()
    if (!school) return fail("NOT_FOUND", "School not configured", 500)

    // T2: a grade that does not exist is a 422, never a 500; an impossible
    // date too.
    if (body.targetGradeLevelId) {
      const grade = await db.gradeLevel.findUnique({ where: { id: body.targetGradeLevelId }, select: { id: true } })
      if (!grade) return fail("VALIDATION_ERROR", "The chosen grade does not exist", 422)
    }
    if (isNaN(new Date(body.dateOfBirth).getTime())) {
      return fail("VALIDATION_ERROR", "The date of birth is not a real date", 422)
    }

    // T1: one function for all the name columns.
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

    const application = await nextReference(async () => {
      // T1: the HIGHEST existing FAYA-ADM-number plus one, as a number.
      const applicationNo = await nextApplicationNo(db)
      return db.admissionApplication.create({
        data: {
          schoolId: school.id,
          applicationNo,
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
          targetGradeLevelId: body.targetGradeLevelId || null,
          previousSchool: body.previousSchool || null,
          parentName: body.parentName,
          parentPhone: body.parentPhone,
          parentEmail: body.parentEmail || null,
          notes: body.notes || null,
          status: "NEW",
        },
      })
    })

    await logAudit({
      action: "CREATE",
      entity: "AdmissionApplication",
      entityId: application.id,
      meta: { applicationNo: application.applicationNo, source: "public-form" },
      ip,
    })

    return ok({ id: application.id, applicationNo: application.applicationNo }, 201)
  })
}
