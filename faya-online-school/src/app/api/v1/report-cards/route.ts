// Report cards for a student (published-only for students & parents) with
// per-subject lines. R2: a published card serves its newest version — the
// snapshot families first saw or the latest correction — never live grades.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { letterFromPct, gpaFromPct } from "@/lib/grading"
import {
  hasPortalAdminRole,
  getTeacherEmployee,
  getTeacherClassRoomIds,
  getStudentScope,
  getParentChildren,
  isChildOfParent,
} from "@/lib/portal"
import { buildSubjectLines, ensurePublishedSnapshot, parseVersionLines } from "@/lib/report-cards"

/** GET /api/v1/report-cards?studentId=&termId= */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "grades:read")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const studentIdParam = url.searchParams.get("studentId") || ""
    const termId = url.searchParams.get("termId") || ""

    const roles = g.session.roles
    const isAdmin = hasPortalAdminRole(roles)
    const isTeacher = roles.includes("TEACHER")

    let studentId = studentIdParam
    if (roles.includes("STUDENT")) {
      const scope = await getStudentScope(g.session.sub)
      if (!scope) return fail("FORBIDDEN", "No student profile linked", 403)
      if (studentId && studentId !== scope.studentId) {
        return fail("FORBIDDEN", "Students can only view their own report cards", 403)
      }
      studentId = scope.studentId
    } else if (isTeacher) {
      // Teachers are scoped to the classes they teach: the requested student
      // must be actively enrolled in one of them (no cross-class reads).
      const employee = await getTeacherEmployee(g.session.sub)
      if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
      if (!studentId) return fail("VALIDATION_ERROR", "studentId is required", 422)
      const classIds = await getTeacherClassRoomIds(employee.id)
      const enrolled = classIds.length
        ? await db.enrollment.findFirst({
            where: { studentId, status: "ACTIVE", classRoomId: { in: classIds } },
            select: { id: true },
          })
        : null
      if (!enrolled) return fail("FORBIDDEN", "Student is not in one of your classes", 403)
    } else if (!isAdmin) {
      const children = await getParentChildren(g.session.sub)
      if (!studentId) studentId = children[0]?.studentId ?? ""
      if (!studentId || !isChildOfParent(children, studentId)) {
        return fail("FORBIDDEN", "Student is not your child", 403)
      }
    }

    if (!studentId) return fail("VALIDATION_ERROR", "studentId is required", 422)

    const cards = await db.reportCard.findMany({
      where: {
        studentId,
        ...(termId ? { termId } : {}),
        // Students & parents only see published cards (teachers are scoped
        // above; admins unrestricted).
        ...(isTeacher || isAdmin ? {} : { publishedAt: { not: null } }),
      },
      orderBy: { term: { startDate: "desc" } },
      include: { term: { select: { id: true, name: true } } },
    })

    // Normally a no-op: published cards are frozen when they are published.
    for (const card of cards) await ensurePublishedSnapshot(card)

    // One version query serves both the displayed snapshot and the staff
    // history.
    const cardIds = cards.map((c) => c.id)
    const allVersions = cardIds.length
      ? await db.reportCardVersion.findMany({
          where: { cardId: { in: cardIds } },
          orderBy: { version: "desc" },
        })
      : []
    const versionsByCard = new Map<string, typeof allVersions>()
    for (const v of allVersions) {
      const list = versionsByCard.get(v.cardId) ?? []
      list.push(v)
      versionsByCard.set(v.cardId, list)
    }

    // Only unpublished cards (staff only) follow the current gradebook.
    const liveLinesByTerm = new Map<string, Awaited<ReturnType<typeof buildSubjectLines>>>()
    for (const t of new Set(cards.filter((c) => !c.publishedAt).map((c) => c.termId))) {
      liveLinesByTerm.set(t, await buildSubjectLines(db, studentId, t))
    }

    return ok({
      items: cards.map((card) => {
        const latest = card.publishedAt ? (versionsByCard.get(card.id) ?? [])[0] ?? null : null
        const shown = latest ?? card
        const lines = latest ? (parseVersionLines(latest.lines) ?? []) : (liveLinesByTerm.get(card.termId) ?? [])
        return {
          id: card.id,
          term: { id: card.term.id, name: card.term.name },
          totalScore: shown.totalScore,
          average: shown.average,
          rank: shown.rank,
          gpa: gpaFromPct(shown.average),
          letter: letterFromPct(shown.average),
          comment: shown.comment,
          publishedAt: card.publishedAt,
          lines,
          // R2: which snapshot this card is showing, with its date. The
          // reason is written for staff, so it stays in the staff-only history.
          version: latest ? { number: latest.version, date: latest.createdAt } : null,
          // Version history is staff-only (fix task 5).
          versions:
            isTeacher || isAdmin
              ? (versionsByCard.get(card.id) ?? []).slice(0, 20).map((v) => ({
                  version: v.version,
                  reason: v.reason,
                  comment: v.comment,
                  average: v.average,
                  publishedAt: v.publishedAt,
                  createdAt: v.createdAt,
                }))
              : [],
        }
      }),
    })
  })
}

