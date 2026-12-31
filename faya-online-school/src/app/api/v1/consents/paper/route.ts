// K2: a paper answer, entered by staff. Only guardians:manage may enter one,
// and the row records that it came on paper and who entered it.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { staffHasPermission } from "@/lib/student-access"
import { consentKind, consentTextFor, guardianIdForUser } from "@/lib/consents"
import { z } from "zod"

const paperSchema = z.object({
  kind: z.string().min(1).max(40),
  value: z.enum(["YES", "NO"]),
  studentId: z.string().max(64).optional(),
  guardianUserId: z.string().max(64).optional(), // the guardian the paper came from
})

/** POST /api/v1/consents/paper */
export async function POST(req: Request) {
  return handle(async () => {
    // Staff access by STAFF role: a teacher who is also a parent does not
    // gain guardians:manage from being a parent.
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    if (!staffHasPermission(g.session.roles, "guardians:manage")) {
      return fail("FORBIDDEN", "Insufficient permissions", 403)
    }

    const parsed = paperSchema.safeParse(await req.json())
    if (!parsed.success) {
      return fail("VALIDATION_ERROR", "Invalid request data", 422, parsed.error.issues)
    }
    const body = parsed.data
    const kind = consentKind(body.kind)
    if (!kind) return fail("VALIDATION_ERROR", "Unknown consent kind", 422)

    // The guardian whose paper this is: named directly, or — for a guardian
    // kind about themselves — the guardian linked to the named student's
    // primary guardian? No: a paper answer is by a specific guardian. When
    // the caller gives the student only, take that student's primary
    // guardian's user id (the one the school met on paper).
    let guardianUserId = body.guardianUserId ?? null
    if (kind.subject === "CHILD") {
      if (!body.studentId) return fail("VALIDATION_ERROR", "Choose the child", 422)
      const student = await db.student.findUnique({
        where: { id: body.studentId },
        select: { id: true, guardians: { where: { accessBlocked: false, isPrimary: true }, select: { guardian: { select: { userId: true, id: true } } } } },
      })
      if (!student) return fail("VALIDATION_ERROR", "Choose the child", 422)
      if (!guardianUserId) {
        guardianUserId = student.guardians[0]?.guardian.userId ?? null
        if (!guardianUserId) return fail("VALIDATION_ERROR", "This child has no guardian with an account to attach the paper to", 422)
      } else {
        // The named guardian must actually be an unblocked guardian of the child.
        const linked = await db.studentGuardian.findFirst({
          where: { studentId: student.id, accessBlocked: false, guardian: { userId: guardianUserId } },
          select: { id: true },
        })
        if (!linked) return fail("VALIDATION_ERROR", "That guardian is not linked to this child", 422)
      }
    } else if (body.studentId) {
      return fail("VALIDATION_ERROR", "This kind is about the guardian, not a child", 422)
    }
    const guardianId = await guardianIdForUser(guardianUserId as string)
    if (!guardianId) return fail("VALIDATION_ERROR", "That guardian has no guardian profile", 422)

    const school = await db.school.findFirst({ select: { id: true } })
    const { version } = await consentTextFor(school?.id ?? "", kind.key)

    const answer = await db.consentAnswer.create({
      data: {
        schoolId: school?.id ?? "",
        kind: kind.key,
        subjectKind: kind.subject,
        studentId: kind.subject === "CHILD" ? (body.studentId as string) : null,
        guardianId,
        guardianUserId,
        value: body.value,
        textVersion: version,
        channel: "PAPER",
        enteredById: g.session.sub,
      },
      select: { id: true },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CONSENT_ANSWER",
      entity: "ConsentAnswer",
      entityId: answer.id,
      meta: { kind: kind.key, subjectKind: kind.subject, channel: "PAPER", value: body.value },
      ip: getClientIp(req),
    })

    return ok({ id: answer.id }, 201)
  })
}
