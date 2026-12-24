// Single report card: teacher comment and publication control (P6-13/P6-15).
// Publishing stamps publishedAt so students and parents can see the card.
// R2: a published card serves its newest version — the snapshot families
// first saw (v1) or the latest correction — never live grades.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { ownStudentIds } from "@/lib/student-access"
import { hasPortalAdminRole, getTeacherEmployee, getTeacherClassRoomIds } from "@/lib/portal"
import { letterFromPct, gpaFromPct } from "@/lib/grading"
import { buildSubjectLines, ensurePublishedSnapshot, newestVersion, parseVersionLines } from "@/lib/report-cards"

const patchSchema = z.object({
  comment: z.string().trim().max(1000).nullable().optional(),
  publish: z.boolean().optional(),
})

/** PATCH /api/v1/report-cards/[id] — comment and/or publish state. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "grades:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const card = await db.reportCard.findUnique({
      where: { id },
      include: { student: { select: { id: true, currentClassRoomId: true } } },
    })
    if (!card) return fail("NOT_FOUND", "Report card not found", 404)

    // grades:manage is also held by TEACHER — scope them to their classes.
    if (!hasPortalAdminRole(g.session.roles)) {
      const employee = await getTeacherEmployee(g.session.sub)
      if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
      const classIds = await getTeacherClassRoomIds(employee.id)
      const classRoomId = card.student.currentClassRoomId
      if (!classRoomId || !classIds.includes(classRoomId)) {
        return fail("FORBIDDEN", "Student is not in one of your classes", 403)
      }
    }

    const body = patchSchema.parse(await req.json())

    // Fix task 5: a published card is locked — no comment edits, no
    // unpublish. Corrections go through POST /versions with a reason.
    if (card.publishedAt && (body.comment !== undefined || body.publish === false)) {
      return fail("VALIDATION_ERROR", "Published report cards are locked — issue a new version with a reason", 409)
    }

    // R2: publishing records version 1 (the full card state) in the SAME
    // transaction as the card update — a card is never published without its
    // snapshot.
    const updated = await db.$transaction(async (tx) => {
      const row = await tx.reportCard.update({
        where: { id },
        data: {
          comment: body.comment !== undefined ? body.comment || null : undefined,
          publishedAt: body.publish === undefined ? undefined : body.publish ? (card.publishedAt ?? new Date()) : null,
        },
      })

      if (body.publish === true && !card.publishedAt) {
        const lines = await buildSubjectLines(tx, card.studentId, card.termId)
        await tx.reportCardVersion.create({
          data: {
            cardId: id,
            version: 1,
            reason: "First publication",
            lines: JSON.stringify(lines),
            totalScore: row.totalScore,
            average: row.average,
            rank: row.rank,
            comment: row.comment,
            publishedAt: row.publishedAt,
            createdById: g.session.sub,
          },
        })
      }
      return row
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "ReportCard",
      entityId: id,
      meta: { publish: body.publish ?? null, fields: Object.keys(body) },
      ip: getClientIp(req),
    })

    return ok({ id: updated.id, publishedAt: updated.publishedAt })
  })
}

/** GET /api/v1/report-cards/[id] — one card with subject lines (access-scoped). */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "grades:read")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const card = await db.reportCard.findUnique({
      where: { id },
      include: {
        term: { select: { id: true, name: true, nameAr: true } },
        student: { select: { id: true, fullName: true, fullNameAr: true, studentNo: true, currentClassRoomId: true } },
      },
    })
    if (!card) return fail("NOT_FOUND", "Report card not found", 404)

    const roles = g.session.roles
    const isAdmin = hasPortalAdminRole(roles)
    const isTeacher = roles.includes("TEACHER")

    if (roles.includes("STUDENT")) {
      const own = await ownStudentIds(g.session)
      if (!own.includes(card.studentId)) return fail("FORBIDDEN", "Students can only view their own report cards", 403)
    } else if (isTeacher && !isAdmin) {
      const employee = await getTeacherEmployee(g.session.sub)
      if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
      const classIds = await getTeacherClassRoomIds(employee.id)
      const classRoomId = card.student.currentClassRoomId
      if (!classRoomId || !classIds.includes(classRoomId)) return fail("FORBIDDEN", "Student is not in one of your classes", 403)
    } else if (!isAdmin) {
      const own = await ownStudentIds(g.session)
      if (!own.includes(card.studentId)) return fail("FORBIDDEN", "Student is not your child", 403)
    }

    // Students and parents only receive published cards.
    if (!isTeacher && !isAdmin && !card.publishedAt) {
      return fail("FORBIDDEN", "Report card is not published yet", 403)
    }

    // R2: a published card never follows live grades. Cards published before
    // versioning get their version 1 snapshot on this first read.
    await ensurePublishedSnapshot(card)

    const latest = card.publishedAt ? await newestVersion(db, card.id) : null
    const linesFromVersion = latest ? parseVersionLines(latest.lines) : null

    // Unpublished cards (staff preview) and legacy version rows without
    // stored lines still show the gradebook's subject lines.
    const lines = linesFromVersion ?? (await buildSubjectLines(db, card.studentId, card.termId))

    return ok({
      id: card.id,
      term: card.term,
      student: card.student,
      // The displayed values come from the newest version when one exists.
      totalScore: latest?.totalScore ?? card.totalScore,
      average: latest?.average ?? card.average,
      rank: latest?.rank ?? card.rank,
      gpa: gpaFromPct(latest?.average ?? card.average),
      letter: letterFromPct(latest?.average ?? card.average),
      comment: latest?.comment ?? card.comment,
      publishedAt: card.publishedAt,
      lines,
      // R2: which snapshot a published card is showing, with its date.
      version: latest ? { number: latest.version, reason: latest.reason, date: latest.createdAt } : null,
      // Version history is staff-only (fix task 5).
      versions:
        isTeacher || isAdmin
          ? await db.reportCardVersion.findMany({
              where: { cardId: card.id },
              orderBy: { version: "desc" },
              take: 20,
              select: { version: true, reason: true, comment: true, average: true, publishedAt: true, createdAt: true },
            })
          : [],
    })
  })
}
