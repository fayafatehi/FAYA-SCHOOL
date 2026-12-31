// K2: the family's answers.
//
// GET /api/v1/consents — the parent's Permissions page data: every kind with
//   its current text and the parent's standing answer (and, for child kinds,
//   the family's effective state). PARENT only.
// POST /api/v1/consents — one answer, a new immutable row. A student cannot
//   answer; a blocked guardian cannot answer; a child kind must be one of
//   the caller's own children (getParentChildren — blocked links give
//   nothing); a guardian kind is about the caller themselves.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { getParentChildren } from "@/lib/portal"
import { CONSENT_KINDS, consentKind, consentTextFor, guardianCanAnswer, guardianIdForUser, waitingQuestionsForParent } from "@/lib/consents"
import { z } from "zod"

/** GET /api/v1/consents */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response

    if (!g.session.roles.includes("PARENT")) {
      return fail("FORBIDDEN", "Consents are answered by parents and guardians", 403)
    }
    const guardianId = await guardianIdForUser(g.session.sub)
    if (!guardianId) return ok({ guardian: false, waiting: 0, kinds: [] })

    const school = await db.school.findFirst({ select: { id: true } })
    const children = await getParentChildren(g.session.sub)
    const kinds = []
    for (const kind of CONSENT_KINDS) {
      const text = await consentTextFor(school?.id ?? "", kind.key)
      if (kind.subject === "CHILD") {
        const perChild = []
        for (const child of children) {
          const mine = await db.consentAnswer.findFirst({
            where: { guardianId, kind: kind.key, textVersion: text.version, studentId: child.studentId },
            orderBy: { createdAt: "desc" },
            select: { value: true },
          })
          perChild.push({ studentId: child.studentId, childName: child.fullName, value: (mine?.value as "YES" | "NO") ?? null })
        }
        kinds.push({ key: kind.key, titleEn: kind.titleEn, titleAr: kind.titleAr, subject: kind.subject, version: text.version, textEn: text.textEn, textAr: text.textAr, perChild })
      } else {
        const mine = await db.consentAnswer.findFirst({
          where: { guardianId, kind: kind.key, textVersion: text.version },
          orderBy: { createdAt: "desc" },
          select: { value: true },
        })
        kinds.push({ key: kind.key, titleEn: kind.titleEn, titleAr: kind.titleAr, subject: kind.subject, version: text.version, textEn: text.textEn, textAr: text.textAr, perChild: [], value: (mine?.value as "YES" | "NO") ?? null })
      }
    }

    const waiting = await waitingQuestionsForParent(g.session.sub)
    return ok({ guardian: true, waiting, kinds })
  })
}

const answerSchema = z.object({
  kind: z.string().min(1).max(40),
  value: z.enum(["YES", "NO"]),
  studentId: z.string().max(64).optional(),
})

/** POST /api/v1/consents */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response

    if (!g.session.roles.includes("PARENT") || g.session.roles.includes("STUDENT")) {
      return fail("FORBIDDEN", "Consents are answered by parents and guardians", 403)
    }
    const guardianId = await guardianIdForUser(g.session.sub)
    if (!guardianId || !(await guardianCanAnswer(g.session.sub))) {
      return fail("FORBIDDEN", "This account cannot answer consent questions", 403)
    }

    const parsed = answerSchema.safeParse(await req.json())
    if (!parsed.success) {
      return fail("VALIDATION_ERROR", "Invalid request data", 422, parsed.error.issues)
    }
    const body = parsed.data
    const kind = consentKind(body.kind)
    if (!kind) return fail("VALIDATION_ERROR", "Unknown consent kind", 422)

    let studentId: string | null = null
    if (kind.subject === "CHILD") {
      if (!body.studentId) return fail("VALIDATION_ERROR", "Choose the child", 422)
      const children = await getParentChildren(g.session.sub)
      if (!children.some((c) => c.studentId === body.studentId)) {
        return fail("VALIDATION_ERROR", "Choose the child", 422)
      }
      studentId = body.studentId
    } else if (body.studentId) {
      return fail("VALIDATION_ERROR", "This kind is about the guardian, not a child", 422)
    }

    const school = await db.school.findFirst({ select: { id: true } })
    const { version } = await consentTextFor(school?.id ?? "", kind.key)

    const answer = await db.consentAnswer.create({
      data: {
        schoolId: school?.id ?? "",
        kind: kind.key,
        subjectKind: kind.subject,
        studentId,
        guardianId,
        guardianUserId: g.session.sub,
        value: body.value,
        textVersion: version,
        channel: "PORTAL",
      },
      select: { id: true },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CONSENT_ANSWER",
      entity: "ConsentAnswer",
      entityId: answer.id,
      meta: { kind: kind.key, subjectKind: kind.subject, channel: "PORTAL", value: body.value },
      ip: getClientIp(req),
    })

    const waiting = await waitingQuestionsForParent(g.session.sub)
    return ok({ id: answer.id, waiting }, 201)
  })
}
