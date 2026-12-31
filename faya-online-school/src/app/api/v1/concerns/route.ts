// K1 (plan v3): concern reporting.
//
// POST /api/v1/concerns — every signed-in person files a concern.
//   The body text lives ONLY in the ConcernReport row: it never reaches the
//   audit log, the notifications, an export or an error message. The rate
//   limit is 10 reports an hour per person; the refusal carries the school's
//   welfare work phone so a child can call instead. The reference number is
//   computed inside the transaction and retried on a collision (the
//   nextReference pattern), so two reports at once cannot take one number.
//   The officers' in-app notice says "a new report is waiting" and nothing
//   else — no name, no kind, no text.
//
// GET /api/v1/concerns — the inbox for the two named people (and the
//   principal for the reports routed to them). The list shows number, date,
//   kind and state — never the text. Unopened first.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { rateLimit } from "@/lib/rate-limit"
import { logAudit, getClientIp } from "@/lib/audit"
import { nextReference } from "@/lib/seq"
import { getParentChildren } from "@/lib/portal"
import { studentAccess, FAMILY_ROLES } from "@/lib/student-access"
import { namedConcernRole, welfareAssignmentComplete, concernInboxWhere, welfareWorkPhone } from "@/lib/concern-access"
import { z } from "zod"

const CATEGORIES = ["HURT_OR_AFRAID", "BULLYING", "ONLINE", "STAFF", "HEALTH_HOME", "OTHER"] as const

const createSchema = z.object({
  category: z.enum(CATEGORIES),
  aboutKind: z.enum(["SELF", "CHILD", "OTHER"]),
  studentId: z.string().max(64).optional(),
  aboutText: z.string().trim().max(200).optional(),
  aboutOfficer: z.enum(["OFFICER", "BACKUP"]).optional(),
  body: z.string().trim().min(10).max(4000),
  // K3: "report this message" — the reported message's id. Only the
  // RECIPIENT of a message may report it.
  messageId: z.string().max(64).optional(),
})

/** The school's welfare work phone comes from the settings row
 *  "welfare.workPhone" — see src/lib/concern-access.ts. */

/** The active users holding a role key — the principal recipients. */
async function usersWithRole(roleKey: string): Promise<string[]> {
  const rows = await db.userRole.findMany({
    where: { role: { key: roleKey }, user: { isActive: true } },
    select: { userId: true },
  })
  return rows.map((r) => r.userId)
}

async function notifyRecipients(userIds: string[]) {
  const unique = [...new Set(userIds)].filter(Boolean)
  if (unique.length === 0) return
  await db.notification.createMany({
    data: unique.map((userId) => ({
      userId,
      title: "A new report is waiting",
      titleAr: "بلاغ جديد بانتظارك",
      body: "Open the concerns inbox to read it.",
      bodyAr: "افتح صندوق البلاغات لقراءته.",
      type: "INFO",
      link: "/admin/concerns",
    })),
  })
}

/** POST /api/v1/concerns */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response

    const limiter = rateLimit(`concerns:${g.session.sub}`, 10, 3_600_000)
    if (!limiter.allowed) {
      const phone = await welfareWorkPhone()
      return fail("RATE_LIMITED", phone ? `Too many reports in one hour — please call ${phone} instead` : "Too many reports in one hour — please try again later", 429, {
        retryAfterSec: limiter.retryAfterSec,
        phone,
      })
    }

    const parsed = createSchema.safeParse(await req.json())
    if (!parsed.success) {
      return fail("VALIDATION_ERROR", "Invalid request data", 422, parsed.error.issues)
    }
    const body = parsed.data

    // Who may be named as "a child" depends on the caller's own rule: a
    // student names themselves, a parent names children from
    // getParentChildren (blocked links give nothing), a staff member names
    // students their access already allows.
    const roles = g.session.roles
    let studentId: string | null = null
    if (body.aboutKind === "CHILD") {
      if (!body.studentId) return fail("VALIDATION_ERROR", "Choose who the concern is about", 422)
      if (roles.includes("STUDENT")) {
        return fail("VALIDATION_ERROR", "Choose who the concern is about", 422)
      }
      // L1.3: a teacher who is also a parent may name their own child OR a
      // pupil of their class — the child is allowed when EITHER rule allows
      // it. The family rule reads only unblocked links
      // (getParentChildren); the staff rule rides studentAccess.
      const familyChildren = roles.includes("PARENT") ? await getParentChildren(g.session.sub) : []
      const familyAllows = familyChildren.some((c) => c.studentId === body.studentId)
      const staffAllows = roles.some((r) => !FAMILY_ROLES.includes(r))
        ? await (async () => {
            const access = await studentAccess({ sub: g.session.sub, roles }, "students:read")
            return access.all || access.studentIds.includes(body.studentId as string)
          })()
        : false
      if (!familyAllows && !staffAllows) {
        return fail("VALIDATION_ERROR", "Choose who the concern is about", 422)
      }
      studentId = body.studentId
    } else if (body.aboutKind === "SELF" && roles.includes("STUDENT")) {
      const self = await db.student.findUnique({ where: { userId: g.session.sub }, select: { id: true } })
      studentId = self?.id ?? null
    }
    if (body.aboutKind === "OTHER" && !body.aboutText) {
      return fail("VALIDATION_ERROR", "Write who the concern is about", 422)
    }

    const { officerUserId, backupUserId, complete } = await welfareAssignmentComplete()

    // A report about one of the two named people goes ONLY to the other one
    // and to the principal — the person it is about is never told, not even
    // with a count.
    const about = body.aboutOfficer ?? null
    // L1.1: the person a report is about is NEVER a recipient, even when
    // they also hold the PRINCIPAL role.
    const principals = (await usersWithRole("PRINCIPAL")).filter((id) => id !== (about === "OFFICER" ? officerUserId : backupUserId))
    let notify: string[]
    if (about === "OFFICER") {
      notify = [...(backupUserId ? [backupUserId] : []), ...principals]
    } else if (about === "BACKUP") {
      notify = [...(officerUserId ? [officerUserId] : []), ...principals]
    } else if (complete) {
      notify = [officerUserId as string, backupUserId as string]
    } else {
      notify = await usersWithRole("PRINCIPAL")
    }

    const reporter = await db.user.findUnique({ where: { id: g.session.sub }, select: { id: true, fullName: true } })
    if (!reporter) return fail("UNAUTHENTICATED", "Authentication required", 401)

    // K3: the reported message must exist and must have been received by the
    // reporter — a sender cannot report their own message to dodge the
    // policy, and nobody reports a message they were never part of.
    let aboutMessageId: string | null = null
    if (body.messageId) {
      const message = await db.message.findUnique({ where: { id: body.messageId }, select: { id: true, recipientId: true } })
      if (!message || message.recipientId !== g.session.sub) {
        return fail("VALIDATION_ERROR", "You can only report a message you received", 422)
      }
      aboutMessageId = message.id
    }

    const report = await nextReference(async () =>
      db.$transaction(async (tx) => {
        const school = await tx.school.findFirst({ select: { id: true } })
        if (!school) throw new Error("no school")
        // L1.2: a random six-digit number, unique per school — sequential
        // numbers let a named person count the reports they are not allowed
        // to see from the gaps.
        const referenceNo = 100000 + Math.floor(Math.random() * 900000)
        return tx.concernReport.create({
          data: {
            schoolId: school.id,
            referenceNo,
            reporterUserId: reporter.id,
            reporterRole: roles[0] ?? "STUDENT",
            aboutKind: body.aboutKind,
            studentId,
            aboutText: body.aboutKind === "OTHER" ? body.aboutText : null,
            aboutOfficer: about,
            category: body.category,
            aboutMessageId,
            body: body.body,
          },
          select: { id: true, referenceNo: true },
        })
      }),
    )

    await notifyRecipients(notify)

    // That a report was filed, by its id: never the words, the child or the
    // kind. Those are on the report itself, for its readers only.
    await logAudit({
      userId: g.session.sub,
      action: "CONCERN_REPORT_CREATE",
      entity: "ConcernReport",
      entityId: report.id,
      ip: getClientIp(req),
    })

    return ok(
      {
        id: report.id,
        referenceNo: report.referenceNo,
        // What happens next, so a child knows the report did not vanish.
        next: "The welfare officer will look at it. You can check the state on this page at any time.",
      },
      201,
    )
  })
}

/** GET /api/v1/concerns — the inbox list. Never contains the text. */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response

    const roles = g.session.roles
    const named = await namedConcernRole(g.session.sub)
    const principalRoute = roles.includes("PRINCIPAL")
    if (!named && !principalRoute) {
      return fail("FORBIDDEN", "Insufficient permissions", 403)
    }

    const where = await concernInboxWhere(g.session.sub, roles)
    const rows = await db.concernReport.findMany({
      where,
      orderBy: { createdAt: "asc" },
      take: 200,
      select: { id: true, referenceNo: true, createdAt: true, category: true, state: true, firstOpenedAt: true, aboutOfficer: true },
    })
    // Unopened first, then by age — computed here so both SQLite and
    // PostgreSQL behave the same.
    rows.sort((a, b) => {
      const ao = a.firstOpenedAt === null ? 0 : 1
      const bo = b.firstOpenedAt === null ? 0 : 1
      if (ao !== bo) return ao - bo
      return a.createdAt.getTime() - b.createdAt.getTime()
    })

    return ok({
      reports: rows.slice(0, 100).map((r) => ({
        id: r.id,
        referenceNo: r.referenceNo,
        createdAt: r.createdAt.toISOString(),
        category: r.category,
        state: r.state,
        opened: r.firstOpenedAt !== null,
        aboutOfficer: r.aboutOfficer,
      })),
    })
  })
}
