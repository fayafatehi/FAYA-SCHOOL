// K2: a paper answer, entered by staff. Only guardians:manage may enter one,
// and the row records that it came on paper and who entered it.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { staffHasPermission } from "@/lib/student-access"
import { consentKind, consentTextFor } from "@/lib/consents"
import { z } from "zod"

const paperSchema = z.object({
  kind: z.string().min(1).max(40),
  value: z.enum(["YES", "NO"]),
  studentId: z.string().max(64).optional(),
  // L1.6: the guardian the paper came from — the GUARDIAN ROW's id, so a
  // guardian without a user account can have a paper answer too.
  guardianId: z.string().max(64).optional(),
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

    // L1.6: the paper answer belongs to a specific guardian — identified by
    // the GUARDIAN ROW's id, so a guardian without an account works too.
    // GUARDIAN-kind answers (WhatsApp, news and offers) are about the
    // guardian themselves: without a guardian the answer is a 422 that says
    // what is missing — never a 500.
    const guardianId = body.guardianId ?? null
    let guardianUserId: string | null = null
    if (kind.subject === "CHILD") {
      if (!body.studentId) return fail("VALIDATION_ERROR", "Choose the child", 422)
      if (!guardianId) return fail("VALIDATION_ERROR", "Choose the guardian the paper came from", 422)
      const linked = await db.studentGuardian.findFirst({
        where: { studentId: body.studentId, accessBlocked: false, guardianId },
        select: { id: true, guardian: { select: { userId: true } } },
      })
      if (!linked) return fail("VALIDATION_ERROR", "That guardian is not an unblocked guardian of this child", 422)
      guardianUserId = linked.guardian.userId
    } else {
      if (!guardianId) return fail("VALIDATION_ERROR", "Choose the guardian the paper came from", 422)
      const guardian = await db.guardian.findUnique({ where: { id: guardianId }, select: { id: true, userId: true } })
      if (!guardian) return fail("VALIDATION_ERROR", "That guardian does not exist", 422)
      guardianUserId = guardian.userId
    }
    if (guardianId && !(await db.guardian.findUnique({ where: { id: guardianId }, select: { id: true } }))) {
      return fail("VALIDATION_ERROR", "That guardian does not exist", 422)
    }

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
