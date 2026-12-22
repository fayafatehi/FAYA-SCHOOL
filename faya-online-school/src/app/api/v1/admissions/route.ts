import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle, parseListParams, listMeta } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { rateLimit } from "@/lib/rate-limit"
import { nextReference } from "@/lib/seq"
import { dateString } from "@/lib/validation"

// Public application submission needs no auth; admin listing needs admissions:read.
const publicCreateSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  fullNameAr: z.string().trim().max(120).optional().or(z.literal("")),
  gender: z.enum(["MALE", "FEMALE"]),
  dateOfBirth: dateString,
  nationality: z.string().trim().max(60).optional().or(z.literal("")),
  targetGradeLevelId: z.string().optional().or(z.literal("")),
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
            { applicationNo: { contains: p.search } },
            { parentName: { contains: p.search } },
            { parentPhone: { contains: p.search } },
          ]
        : undefined,
    }

    const [total, rows, counts] = await Promise.all([
      db.admissionApplication.count({ where }),
      db.admissionApplication.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: p.skip,
        take: p.take,
        include: { targetGradeLevel: true, student: { select: { id: true, studentNo: true } } },
      }),
      db.admissionApplication.groupBy({ by: ["status"], _count: { _all: true } }),
    ])

    const statusCounts: Record<string, number> = {}
    for (const c of counts) statusCounts[c.status] = c._count._all

    return ok({
      meta: listMeta(total, p),
      counts: statusCounts,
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

    const application = await nextReference(async () => {
      // Sequential application number FAYA-ADM-0001, regenerated on each retry.
      const count = await db.admissionApplication.count()
      const applicationNo = `FAYA-ADM-${String(count + 1).padStart(4, "0")}`
      return db.admissionApplication.create({
        data: {
          schoolId: school.id,
          applicationNo,
          fullName: body.fullName,
          fullNameAr: body.fullNameAr || null,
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
