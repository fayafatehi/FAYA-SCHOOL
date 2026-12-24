import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { nextReference } from "@/lib/seq"

const enrollSchema = z.object({
  classRoomId: z.string().optional().or(z.literal("")),
  guardianRelationship: z.enum(["FATHER", "MOTHER", "OTHER"]).default("FATHER"),
  custody: z.enum(["SOLE", "JOINT", "NONE"]).default("SOLE"),
})

/** Thrown inside the transaction when another request enrolled first (fix task 6). */
class AlreadyEnrolledError extends Error {}

/** POST /api/v1/admissions/[id]/enroll — convert an approved application into a student. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "admissions:manage")
    if (isGuardFailure(g)) return g.response
    if (!g.session.perms.includes("*") && !g.session.perms.includes("students:create")) {
      return fail("FORBIDDEN", "Creating students is required to enroll", 403)
    }
    const { id } = await ctx.params
    const body = enrollSchema.parse(await req.json())

    const application = await db.admissionApplication.findUnique({ where: { id } })
    if (!application) return fail("NOT_FOUND", "Application not found", 404)
    // A re-clicked enroll reports ALREADY_ENROLLED (checked before the
    // transition rule) — fix task 6.
    if (application.studentId) {
      return fail("ALREADY_ENROLLED", "Application already converted to a student", 409)
    }
    if (application.status !== "APPROVED") {
      return fail("INVALID_TRANSITION", "Only approved applications can be enrolled", 409)
    }

    const activeYear = await db.academicYear.findFirst({ where: { isActive: true } })

    const classRoomId: string | null = body.classRoomId || null
    if (classRoomId) {
      const cls = await db.classRoom.findUnique({ where: { id: classRoomId } })
      if (!cls) return fail("VALIDATION_ERROR", "Selected class not found", 422)
    }

    let student
    try {
      student = await nextReference(async () => {
        // Sequential student number continues after existing students,
        // regenerated on each retry.
        const count = await db.student.count()
        const studentNo = `FAYA-STU-${String(count + 1).padStart(4, "0")}`
        // Fix task 6: everything happens in ONE transaction — the application
        // is re-checked and flagged inside it, so a double click (or two
        // concurrent requests) can never create two students: the loser's
        // whole transaction rolls back.
        return db.$transaction(async (tx) => {
          const guardian = application.parentPhone
            ? await tx.guardian.findFirst({ where: { phone: application.parentPhone } })
            : null

          const created = await tx.student.create({
            data: {
              schoolId: application.schoolId,
              studentNo,
              fullName: application.fullName,
              fullNameAr: application.fullNameAr,
              gender: application.gender,
              dateOfBirth: application.dateOfBirth,
              nationality: application.nationality,
              address: null,
              previousSchool: application.previousSchool,
              status: "ACTIVE",
              enrolledAt: new Date(),
              currentClassRoomId: classRoomId,
              guardians: {
                create: guardian
                  ? {
                      // Fix task 6: match an existing guardian by phone —
                      // reuse that guardian instead of creating a duplicate.
                      isPrimary: true,
                      custody: body.custody,
                      isEmergency: true,
                      guardianId: guardian.id,
                    }
                  : {
                      isPrimary: true,
                      custody: body.custody,
                      isEmergency: true,
                      guardian: {
                        create: {
                          fullName: application.parentName,
                          relationship: body.guardianRelationship,
                          phone: application.parentPhone,
                          email: application.parentEmail,
                        },
                      },
                    },
              },
            },
            include: { guardians: { include: { guardian: { select: { id: true } } } } },
          })

          if (classRoomId && activeYear) {
            await tx.enrollment.create({
              data: { studentId: created.id, classRoomId, academicYearId: activeYear.id },
            })
          }

          // Conditional flag: only the FIRST request wins the transition; the
          // application row is the arbiter inside this transaction.
          const flagged = await tx.admissionApplication.updateMany({
            where: { id, status: "APPROVED", studentId: null },
            data: { status: "ENROLLED", studentId: created.id },
          })
          if (flagged.count !== 1) throw new AlreadyEnrolledError()

          return created
        })
      })
    } catch (e) {
      if (e instanceof AlreadyEnrolledError) {
        return fail("ALREADY_ENROLLED", "Application already converted to a student", 409)
      }
      throw e
    }

    await logAudit({
      userId: g.session.sub,
      action: "ENROLL",
      entity: "AdmissionApplication",
      entityId: id,
      meta: {
        studentId: student.id,
        studentNo: student.studentNo,
        applicationNo: application.applicationNo,
        guardianMatched: !!application.parentPhone,
        guardianReused: !!student.guardians[0]?.guardianId,
      },
      ip: getClientIp(req),
    })

    return ok({ studentId: student.id, studentNo: student.studentNo }, 201)
  })
}
