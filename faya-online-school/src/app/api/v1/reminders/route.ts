import { z } from "zod"

import { db } from "@/lib/prisma"
import { invoiceOutstanding } from "@/lib/finance-extras"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { eventsForAudiences } from "@/lib/events"
import { renderTemplate, pickTemplateLocale, sendInApp, type Channel } from "@/lib/notify"
import { enqueueOutbox, DuplicateOutboxError, schoolDayOf, type OutboxRow } from "@/lib/outbox"
import { dueWindow, formatMoney, reminderTargets, isoDate, type ReminderTargetRow } from "@/lib/reminders"
import { invoiceInstalmentView } from "@/lib/instalments"

const KINDS = ["FEES", "FEES_OVERDUE", "EXAMS", "HOMEWORK", "EVENTS"] as const
type ReminderKind = (typeof KINDS)[number]

const MAX_SENDS = 200

type TargetRow = ReminderTargetRow & {
  parentUserId: string | null
  name: string
  studentName: string | null
  payload: Record<string, string | number>
  // U2: what this reminder is ABOUT — the invoice / exam / assignment / event
  // id, for the dedupe key (nothing goes out twice).
  sourceId?: string | null
}

type InlineTemplate = {
  subjectEn: string
  subjectAr: string
  bodyEn: string
  bodyAr: string
}

type TemplateRow = {
  subjectEn?: string | null
  subjectAr?: string | null
  bodyEn: string
  bodyAr: string
}

// Homework and events have no system template — inline bilingual copy instead.
const HOMEWORK_MESSAGE: InlineTemplate = {
  subjectEn: "Homework due: {{title}}",
  subjectAr: "واجب مستحق: {{titleAr}}",
  bodyEn: 'Dear parent, the homework "{{title}}" in {{subject}} for {{studentName}} is due on {{dueDate}}. Please make sure it is submitted on time.',
  bodyAr: 'ولي الأمر المحترم، واجب "{{titleAr}}" في مادة {{subjectAr}} الخاص بالطالب {{studentName}} يستحق في {{dueDate}}. نرجو ضمان التسليم في الوقت المحدد.',
}

const EVENTS_MESSAGE: InlineTemplate = {
  subjectEn: "Upcoming event: {{title}}",
  subjectAr: "فعالية قادمة: {{titleAr}}",
  bodyEn: 'Dear parent, the event "{{title}}" starts on {{date}}. You are warmly invited to attend.',
  bodyAr: 'ولي الأمر المحترم، تبدأ فعاليتنا "{{titleAr}}" في {{date}}. نرحب بحضوركم.',
}

// Fallbacks (mirroring the seeded system templates) in case a template row is missing.
const FEE_FALLBACK: InlineTemplate = {
  subjectEn: "Fee reminder — {{studentName}}",
  subjectAr: "تذكير بالرسوم — {{studentName}}",
  bodyEn: "Dear parent, the invoice for {{studentName}} ({{amount}}) is due on {{dueDate}}. Please settle it at the school finance office.",
  bodyAr: "ولي الأمر المحترم، الفاتورة الخاصة بالطالب {{studentName}} بمبلغ {{amount}} تستحق في {{dueDate}}. نرجو السداد في مكتب المالية.",
}

const EXAM_FALLBACK: InlineTemplate = {
  subjectEn: "Upcoming exam: {{examTitle}}",
  subjectAr: "اختبار قادم: {{examTitle}}",
  bodyEn: "Dear parent, {{studentName}} has {{examTitle}} on {{examDate}}. Please make sure the revision plan is followed.",
  bodyAr: "ولي الأمر المحترم، لدى الطالب {{studentName}} اختبار {{examTitle}} بتاريخ {{examDate}}. نرجو المتابعة وفق خطة المراجعة.",
}

const CHANNEL_BY_KIND: Record<ReminderKind, Channel> = {
  FEES: "SMS",
  FEES_OVERDUE: "SMS",
  EXAMS: "EMAIL",
  HOMEWORK: "SMS",
  EVENTS: "EMAIL",
}

function fmtDateTime(d: Date): string {
  return d.toISOString().slice(0, 16).replace("T", " ")
}

type GuardianLink = {
  guardian: { id: string; fullName: string; phone: string | null; email: string | null; userId: string | null }
}

/** Guardians grouped per student, for the "student + their guardians" target model.
 *  S2: a guardian blocked from that child (accessBlocked) is never a target
 *  for the child's reminders; their other, unblocked children still reach them. */
async function guardiansByStudent(studentIds: string[]): Promise<Map<string, GuardianLink[]>> {
  const map = new Map<string, GuardianLink[]>()
  if (studentIds.length === 0) return map
  const links = await db.studentGuardian.findMany({
    where: { studentId: { in: studentIds }, accessBlocked: false },
    select: {
      studentId: true,
      guardian: { select: { id: true, fullName: true, phone: true, email: true, userId: true } },
    },
  })
  for (const link of links) {
    const list = map.get(link.studentId) ?? []
    list.push(link)
    map.set(link.studentId, list)
  }
  return map
}

async function studentsOfClass(classIds: string[]) {
  if (classIds.length === 0) return []
  return db.student.findMany({
    where: { currentClassRoomId: { in: classIds }, status: "ACTIVE" },
    select: { id: true, fullName: true, fullNameAr: true, currentClassRoomId: true },
  })
}

/** Collect raw target rows (student-guardian pairs with contact + template payload). */
async function collectRows(kind: ReminderKind, schoolId: string, win: { start: Date; end: Date }): Promise<TargetRow[]> {
  if (kind === "FEES" || kind === "FEES_OVERDUE") {
    const overdueMode = kind === "FEES_OVERDUE"
    const invoices = await db.invoice.findMany({
      // S5: a DRAFT waits for approval — no reminder goes out for one.
      where: { schoolId, status: { notIn: ["PAID", "CANCELLED", "DRAFT"] } },
      select: {
        id: true,
        studentId: true,
        total: true,
        paid: true,
        credited: true,
        refunded: true,
        dueDate: true,
        student: { select: { fullName: true, fullNameAr: true } },
        instalments: { orderBy: { number: "asc" }, select: { number: true, dueDate: true, amount: true } },
      },
    })
    // M4: reminders go by INSTALMENT — the open part and its own date, not
    // the whole invoice. Overdue parts are their own choice: a day begins
    // and ends in the school's time zone (an invoice past its date used to
    // get no reminder at all).
    const schoolTz = (await db.school.findFirst({ select: { timezone: true } }))?.timezone ?? "Asia/Aden"
    const { schoolDayStart } = await import("@/lib/ai-limits")
    const dayStart = schoolDayStart(new Date(), schoolTz)

    type FeeRow = { studentId: string; studentName: string; amount: string; dueDate: string; invoiceId: string }
    const feeRows: FeeRow[] = []
    for (const inv of invoices) {
      const view = invoiceInstalmentView(inv, inv.instalments, dayStart)
      const studentName = inv.student.fullNameAr ?? inv.student.fullName
      if (inv.instalments.length > 0) {
        for (const st of view.states) {
          if (st.openAmount <= 0.001) continue
          const inWindow = overdueMode
            ? st.dueDate.getTime() < dayStart.getTime()
            : st.dueDate >= win.start && st.dueDate <= win.end
          if (inWindow) {
            feeRows.push({ studentId: inv.studentId, studentName, amount: formatMoney(st.openAmount), dueDate: isoDate(st.dueDate), invoiceId: inv.id })
          }
        }
      } else {
        const owed = invoiceOutstanding(inv)
        if (owed <= 0.001) continue
        const inWindow = overdueMode ? !!inv.dueDate && inv.dueDate.getTime() < dayStart.getTime() : !!inv.dueDate && inv.dueDate >= win.start && inv.dueDate <= win.end
        if (inWindow) {
          feeRows.push({ studentId: inv.studentId, studentName, amount: formatMoney(owed), dueDate: inv.dueDate ? isoDate(inv.dueDate) : "", invoiceId: inv.id })
        }
      }
    }
    const links = await guardiansByStudent(feeRows.map((r) => r.studentId))
    return feeRows.flatMap((row) =>
      (links.get(row.studentId) ?? []).map((link) => ({
        studentId: row.studentId,
        parentId: link.guardian.id,
        parentUserId: link.guardian.userId,
        contact: link.guardian.phone || null,
        name: link.guardian.fullName,
        studentName: row.studentName,
        sourceId: row.invoiceId,
        payload: {
          studentName: row.studentName,
          amount: row.amount,
          dueDate: row.dueDate,
        },
      }))
    )
  }

  if (kind === "EXAMS") {
    const exams = await db.exam.findMany({
      where: { schoolId, status: "SCHEDULED", examDate: { gte: win.start, lte: win.end } },
      select: { id: true, classRoomId: true, title: true, titleAr: true, examDate: true },
    })
    const students = await studentsOfClass([...new Set(exams.map((e) => e.classRoomId))])
    const links = await guardiansByStudent(students.map((s) => s.id))
    return exams.flatMap((exam) =>
      students
        .filter((s) => s.currentClassRoomId === exam.classRoomId)
        .flatMap((student) =>
          (links.get(student.id) ?? []).map((link) => ({
            studentId: student.id,
            parentId: link.guardian.id,
            parentUserId: link.guardian.userId,
            contact: link.guardian.email || null,
            name: link.guardian.fullName,
            studentName: student.fullNameAr ?? student.fullName,
            sourceId: exam.id,
            payload: {
              studentName: student.fullNameAr ?? student.fullName,
              examTitle: exam.titleAr ?? exam.title,
              examDate: isoDate(exam.examDate),
            },
          }))
        )
    )
  }

  if (kind === "HOMEWORK") {
    const assignments = await db.assignment.findMany({
      where: { schoolId, status: "PUBLISHED", dueDate: { gte: win.start, lte: win.end } },
      select: {
        id: true,
        classRoomId: true,
        title: true,
        titleAr: true,
        dueDate: true,
        subject: { select: { name: true, nameAr: true } },
      },
    })
    const students = await studentsOfClass([...new Set(assignments.map((a) => a.classRoomId))])
    const links = await guardiansByStudent(students.map((s) => s.id))
    return assignments.flatMap((assignment) =>
      students
        .filter((s) => s.currentClassRoomId === assignment.classRoomId)
        .flatMap((student) =>
          (links.get(student.id) ?? []).map((link) => ({
            studentId: student.id,
            parentId: link.guardian.id,
            parentUserId: link.guardian.userId,
            contact: link.guardian.phone || null,
            name: link.guardian.fullName,
            studentName: student.fullNameAr ?? student.fullName,
            sourceId: assignment.id,
            payload: {
              title: assignment.title,
              titleAr: assignment.titleAr ?? assignment.title,
              subject: assignment.subject.name,
              subjectAr: assignment.subject.nameAr ?? assignment.subject.name,
              studentName: student.fullNameAr ?? student.fullName,
              dueDate: assignment.dueDate ? isoDate(assignment.dueDate) : "",
            },
          }))
        )
    )
  }

  // EVENTS: events for everyone or for parents go to every guardian, once per event.
  const events = await db.event.findMany({
    where: { schoolId, startAt: { gte: win.start, lte: win.end }, ...eventsForAudiences(["ALL", "PARENTS"]) },
    select: { id: true, title: true, titleAr: true, startAt: true },
  })
  // S2: "all guardians" event notices still reach a guardian whose only
  // children are blocked ONLY IF another, unblocked child (or no child at
  // all) keeps them a parent here — a hand-sent mail to all parents must not
  // reach the blocked family through a blocked child alone.
  const guardians = await db.guardian.findMany({
    where: { OR: [{ students: { none: {} } }, { students: { some: { accessBlocked: false } } }] },
    select: { id: true, fullName: true, email: true, userId: true },
  })
  return events.flatMap((event) =>
    guardians.map((guardian) => ({
      studentId: guardian.id,
      parentId: guardian.id,
      parentUserId: guardian.userId,
      contact: guardian.email || null,
      name: guardian.fullName,
      studentName: null,
      sourceId: event.id,
      payload: {
        title: event.title,
        titleAr: event.titleAr ?? event.title,
        date: fmtDateTime(event.startAt),
      },
    }))
  )
}

/** Resolve the EN/AR copy for a kind: system template when present, inline otherwise. */
function resolveTemplate(
  kind: ReminderKind,
  fee: TemplateRow | null,
  exam: TemplateRow | null
): TemplateRow & { code: string | null } {
  if (kind === "FEES") {
    return fee
      ? { subjectEn: fee.subjectEn ?? null, subjectAr: fee.subjectAr ?? null, bodyEn: fee.bodyEn, bodyAr: fee.bodyAr, code: "FEE_REMINDER" }
      : { ...FEE_FALLBACK, code: null }
  }
  if (kind === "EXAMS") {
    return exam
      ? { subjectEn: exam.subjectEn ?? null, subjectAr: exam.subjectAr ?? null, bodyEn: exam.bodyEn, bodyAr: exam.bodyAr, code: "EXAM_REMINDER" }
      : { ...EXAM_FALLBACK, code: null }
  }
  return kind === "HOMEWORK" ? { ...HOMEWORK_MESSAGE, code: null } : { ...EVENTS_MESSAGE, code: null }
}

function sampleOf(rows: TargetRow[]) {
  return rows
    .filter((r) => r.contact)
    .slice(0, 5)
    .map((r) => ({ name: r.name, contact: r.contact, studentName: r.studentName }))
}

const postSchema = z.object({
  kind: z.enum(["FEES", "FEES_OVERDUE", "EXAMS", "HOMEWORK", "EVENTS"]),
  daysAhead: z.coerce.number().int().min(0).max(60).default(7),
  dryRun: z.boolean().default(false),
})

/** GET /api/v1/reminders?daysAhead — target counts per reminder kind (notify:read). */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "notify:read")
    if (isGuardFailure(g)) return g.response

    const school = await db.school.findFirst()
    if (!school) return fail("NOT_FOUND", "School not configured", 500)

    const url = new URL(req.url)
    const raw = Number(url.searchParams.get("daysAhead") ?? "7")
    const daysAhead = Math.min(60, Math.max(0, Number.isFinite(raw) ? Math.floor(raw) : 7))
    const win = dueWindow(daysAhead)

    const kinds = await Promise.all(
      KINDS.map(async (kind) => {
        const rows = await collectRows(kind, school.id, win)
        const totals = reminderTargets(rows)
        return { kind, targets: rows.length, withContact: totals.withContact, withoutContact: totals.withoutContact }
      })
    )

    return ok({ daysAhead, kinds })
  })
}

/**
 * POST /api/v1/reminders — preview (dryRun) or run one reminder kind (notify:send).
 * Parents receive the Arabic body; recipients without the channel contact are skipped.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "notify:send")
    if (isGuardFailure(g)) return g.response

    const body = postSchema.parse(await req.json())
    const school = await db.school.findFirst()
    if (!school) return fail("NOT_FOUND", "School not configured", 500)

    const win = dueWindow(body.daysAhead)
    const rows = await collectRows(body.kind, school.id, win)
    const totals = reminderTargets(rows)

    if (body.dryRun) {
      return ok({ kind: body.kind, targets: rows.length, ...totals, sample: sampleOf(rows) })
    }

    if (totals.withContact > MAX_SENDS) {
      return fail("VALIDATION_ERROR", `Too many recipients: ${totals.withContact} (cap ${MAX_SENDS}). Use dryRun=true to preview first.`, 422)
    }

    const [feeTpl, examTpl] = await Promise.all([
      body.kind === "FEES"
        ? db.messageTemplate.findUnique({ where: { schoolId_code: { schoolId: school.id, code: "FEE_REMINDER" } } })
        : Promise.resolve(null),
      body.kind === "EXAMS"
        ? db.messageTemplate.findUnique({ where: { schoolId_code: { schoolId: school.id, code: "EXAM_REMINDER" } } })
        : Promise.resolve(null),
    ])
    const resolved = resolveTemplate(body.kind, feeTpl, examTpl)
    const channel = CHANNEL_BY_KIND[body.kind]
    const counts = { queued: 0, skipped: 0, inApp: 0 }

    // U2: the rows go into the outbox QUEUED — nothing sends in this request.
    // dedupeKey = kind, the source (invoice/exam/assignment/event), the
    // guardian, the channel and the school day: the second press of the same
    // button writes nothing and answers how many went out already.
    const day = schoolDayOf()
    const outRows: OutboxRow[] = []
    for (const row of rows) {
      const hasInApp = body.kind === "EVENTS" && !!row.parentUserId
      if (!row.contact && !hasInApp) {
        counts.skipped++
        continue
      }
      if (!row.contact) continue

      const loc = pickTemplateLocale(resolved, "ar")
      const rendered = renderTemplate(loc.body, row.payload)
      const subject = loc.subject ? renderTemplate(loc.subject, row.payload).text : null
      outRows.push({
        schoolId: school.id,
        kind: "REMINDER",
        channel,
        dedupeKey: `REMINDER:${body.kind}:${row.sourceId ?? "bulk"}:${row.parentId}:${channel}:${day}`,
        recipient: row.contact,
        userId: row.parentUserId,
        subject,
        body: rendered.text,
        templateCode: resolved.code,
        sourceId: row.sourceId ?? null,
      })
      counts.queued++
    }

    let alreadySent = 0
    try {
      await enqueueOutbox(outRows)
    } catch (e) {
      if (e instanceof DuplicateOutboxError) {
        alreadySent = e.existing
        counts.queued = 0
      } else {
        throw e
      }
    }

    // EVENTS additionally reach all parents in-app (guardians with a portal account).
    if (body.kind === "EVENTS") {
      const userIds = [...new Set(rows.map((r) => r.parentUserId).filter((v): v is string => !!v))]
      if (userIds.length > 0) {
        const events = await db.event.findMany({
          where: { schoolId: school.id, startAt: { gte: win.start, lte: win.end }, ...eventsForAudiences(["ALL", "PARENTS"]) },
          select: { id: true, title: true, titleAr: true, startAt: true },
        })
        for (const event of events) {
          const date = fmtDateTime(event.startAt)
          counts.inApp += await sendInApp({
            userIds,
            title: `Upcoming event: ${event.title}`,
            titleAr: `فعالية قادمة: ${event.titleAr ?? event.title}`,
            body: renderTemplate(EVENTS_MESSAGE.bodyEn, { title: event.title, date }).text,
            bodyAr: renderTemplate(EVENTS_MESSAGE.bodyAr, { titleAr: event.titleAr ?? event.title, date }).text,
            type: "EVENT",
            link: "/admin/calendar",
          })
        }
      }
    }

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "NotificationDelivery",
      entityId: null,
      meta: { kind: body.kind, targets: rows.length, counts },
      ip: getClientIp(req),
    })

    return ok({ kind: body.kind, targets: rows.length, alreadySent, ...totals, counts, sample: sampleOf(rows) })
  })
}
