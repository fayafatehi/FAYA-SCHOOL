import { z } from "zod"

import { db } from "@/lib/prisma"
import { nameColumnsOf, searchNameOnly } from "@/lib/name-search"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { nextReference } from "@/lib/seq"
import { nextStudentNo } from "@/lib/next-number"
import { findGuardianMatches, type GuardianMatch } from "@/lib/admissions-guardian"
import { putChildInClass, type SeatCheckResult } from "@/lib/class-seats"
import { mayOverfill, overCapacityMeta, seatAnswer } from "@/lib/seat-answer"

const enrollSchema = z.object({
  classRoomId: z.string().optional().or(z.literal("")),
  guardianRelationship: z.enum(["FATHER", "MOTHER", "OTHER"]).default("FATHER"),
  custody: z.enum(["SOLE", "JOINT", "NONE"]).default("SOLE"),
  // Review finding R1: an existing guardian is never linked automatically.
  // The caller either names the guardian to reuse (guardianId — accepted only
  // from someone who holds guardians:manage and only when that guardian's
  // phone matches the application) or explicitly chooses a new guardian
  // (guardianChoice: "new"). When a same-phone guardian exists and the caller
  // did neither, the API answers 409 with the matches and enrols nobody.
  guardianId: z.string().optional(),
  guardianChoice: z.enum(["new"]).optional(),
  // T2: somebody with classes:manage may enrol into a full class, after the
  // screen asked.
  overCapacity: z.boolean().optional(),
})

/** Thrown inside the transaction when another request enrolled first (fix task 6). */
class AlreadyEnrolledError extends Error {}

/** Thrown inside the transaction when a same-phone guardian exists and the caller did not choose. */
class GuardianMatchRequiredError extends Error {
  constructor(public matches: GuardianMatch[]) {
    super("Guardian match required")
  }
}

/** POST /api/v1/admissions/[id]/enroll — convert an approved application into a student. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "admissions:manage")
    if (isGuardFailure(g)) return g.response
    if (!g.session.perms.includes("*") && !g.session.perms.includes("students:create")) {
      return fail("FORBIDDEN", "Creating students is required to enroll", 403)
    }
    // Naming an existing guardian is a guardians:manage decision (R1).
    const canChooseGuardian = g.session.perms.includes("*") || g.session.perms.includes("guardians:manage")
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
    if (!activeYear) return fail("VALIDATION_ERROR", "No active school year — make one under Academic years first", 422)

    const classRoomId: string | null = body.classRoomId || null
    if (classRoomId) {
      const cls = await db.classRoom.findUnique({ where: { id: classRoomId } })
      if (!cls) return fail("VALIDATION_ERROR", "Selected class not found", 422)
    }

    let outcome
    let seat: SeatCheckResult | null = null
    try {
      outcome = await nextReference(async () => {
        // Fix task 6 + R1: everything happens in ONE transaction, and the
        // application row claims the transition FIRST — so a double click (or
        // any number of concurrent requests) can never create two students:
        // only the first transaction gets past the claim, the losers roll back
        // immediately and return 409, and the winner is the only one left to
        // compute a student number, create the student, link the guardian and
        // flag the application. Any later failure rolls the whole thing back.
        return db.$transaction(
          async (tx) => {
          const claimed = await tx.admissionApplication.updateMany({
            where: { id, status: "APPROVED", studentId: null },
            data: { status: "ENROLLED" },
          })
          if (claimed.count !== 1) throw new AlreadyEnrolledError()

          // T1: the HIGHEST existing FAYA-STU-number plus one, computed after
          // the claim so concurrent requests can never collide on it.
          const studentNo = await nextStudentNo(tx)

          // R1: guardians are matched by phone digits inside the same
          // transaction, and the caller's explicit choice decides what happens.
          const matches = await findGuardianMatches(tx, application.parentPhone)
          let reusedGuardianId: string | null = null
          if (body.guardianId) {
            const chosen = matches.find((m) => m.id === body.guardianId)
            if (chosen && canChooseGuardian) reusedGuardianId = chosen.id
          }
          if (!reusedGuardianId && body.guardianChoice !== "new" && matches.length > 0) {
            // A same-phone guardian exists and the caller did not choose:
            // enrol nobody (the claim rolls back) and show staff who they are.
            throw new GuardianMatchRequiredError(matches)
          }

          const created = await tx.student.create({
            data: {
              schoolId: application.schoolId,
              studentNo,
              // T1: the application's Arabic name parts carry over (they were
              // written through nameColumnsOf, so searchName is already set).
              ...nameColumnsOf({
                fullName: application.fullName,
                fullNameAr: application.fullNameAr,
                firstNameAr: application.firstNameAr,
                fatherNameAr: application.fatherNameAr,
                grandfatherNameAr: application.grandfatherNameAr,
                familyNameAr: application.familyNameAr,
              }),
              fullName: application.fullName,
              fullNameAr: application.fullNameAr,
              gender: application.gender,
              dateOfBirth: application.dateOfBirth,
              nationality: application.nationality,
              address: null,
              previousSchool: application.previousSchool,
              status: "ACTIVE",
              enrolledAt: new Date(),
              guardians: {
                create: reusedGuardianId
                  ? {
                      // Staff confirmed this is the same person: link that
                      // guardian. The application's parent name, relationship,
                      // phone and email are shown beside the chosen guardian's
                      // in the enroll dialog before staff confirm.
                      isPrimary: true,
                      custody: body.custody,
                      isEmergency: true,
                      guardianId: reusedGuardianId,
                    }
                  : {
                      // Default (R1): a NEW guardian is made from the
                      // application, so nobody sees the child until staff
                      // deliberately link or invite the parent.
                      isPrimary: true,
                      custody: body.custody,
                      isEmergency: true,
                      guardian: {
                        create: {
                          ...searchNameOnly({ fullName: application.parentName }),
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

          // T2: the placement goes through the ONE function — the class must
          // exist, be active, belong to the year and have a free seat; the
          // whole enrolment rolls back when it does not.
          if (classRoomId) {
            seat = await putChildInClass(tx, { studentId: created.id, classRoomId, academicYearId: activeYear.id, overCapacity: mayOverfill(g.session.roles, body.overCapacity) })
          }

          // Link the claimed row to the student we created. Only the claim
          // winner can reach this statement.
          const flagged = await tx.admissionApplication.updateMany({
            where: { id, status: "ENROLLED", studentId: null },
            data: { studentId: created.id },
          })
          if (flagged.count !== 1) throw new AlreadyEnrolledError()

          return { student: created, guardianMatched: matches.length > 0, guardianReused: !!reusedGuardianId }
        }, {
          // Concurrent enrolments queue on the database write lock (SQLite in
          // dev, row locks in production); the losers only need enough
          // headroom to see the winner's committed claim and answer 409.
          // T2: Serializable — two people taking the last seat can never
          // both get it.
          isolationLevel: "Serializable",
          maxWait: 10_000,
          timeout: 30_000,
        })
      })
    } catch (e) {
      if (e instanceof AlreadyEnrolledError) {
        return fail("ALREADY_ENROLLED", "Application already converted to a student", 409)
      }
      if (e instanceof GuardianMatchRequiredError) {
        return fail(
          "GUARDIAN_MATCH_REQUIRED",
          "Guardians with this phone already exist — choose same person or new guardian",
          409,
          { matches: e.matches }
        )
      }
      const answer = seatAnswer(e, g.session.roles)
      if (answer) return answer
      throw e
    }

    const { student, guardianMatched, guardianReused } = outcome

    await logAudit({
      userId: g.session.sub,
      action: "ENROLL",
      entity: "AdmissionApplication",
      entityId: id,
      meta: {
        studentId: student.id,
        studentNo: student.studentNo,
        applicationNo: application.applicationNo,
        // R1: guardianMatched = same-phone guardians existed for this
        // application; guardianReused = one of them was linked on purpose.
        guardianMatched,
        guardianReused,
        ...overCapacityMeta(seat),
      },
      ip: getClientIp(req),
    })

    return ok({ studentId: student.id, studentNo: student.studentNo }, 201)
  })
}
