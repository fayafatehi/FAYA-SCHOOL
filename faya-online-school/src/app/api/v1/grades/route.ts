import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { getTeacherEmployee, getStudentScope, getParentChildren, isChildOfParent, GRADE_TYPES } from "@/lib/portal"

const ADMIN_ROLES = new Set(["SUPER_ADMIN", "SCHOOL_ADMIN", "PRINCIPAL", "ACADEMIC_MANAGER"])

type Viewer = "ADMIN" | "TEACHER" | "STUDENT" | "PARENT" | "OTHER"

function viewerKind(roles: string[]): Viewer {
  if (roles.some((r) => ADMIN_ROLES.has(r))) return "ADMIN"
  if (roles.includes("TEACHER")) return "TEACHER"
  if (roles.includes("STUDENT")) return "STUDENT"
  if (roles.includes("PARENT")) return "PARENT"
  return "OTHER"
}

/**
 * GET /api/v1/grades?termId&classSubjectId|studentId
 *  - TEACHER/ADMIN: per-classSubject grade sheet for the class roster.
 *  - STUDENT (self) / PARENT (own child): flat record list for the student.
 */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "grades:read")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const termId = url.searchParams.get("termId")
    const classSubjectId = url.searchParams.get("classSubjectId")
    const studentId = url.searchParams.get("studentId")
    if (!termId || (!classSubjectId && !studentId)) {
      return fail("VALIDATION_ERROR", "termId and (classSubjectId or studentId) are required", 422)
    }

    const term = await db.term.findUnique({ where: { id: termId } })
    if (!term) return fail("NOT_FOUND", "Term not found", 404)

    const kind = viewerKind(g.session.roles)

    if (kind === "STUDENT" || kind === "PARENT") {
      let targetStudentId: string
      if (kind === "STUDENT") {
        const scope = await getStudentScope(g.session.sub)
        if (!scope) return fail("FORBIDDEN", "No student profile linked", 403)
        if (studentId && studentId !== scope.studentId) {
          return fail("FORBIDDEN", "You can only view your own grades", 403)
        }
        targetStudentId = scope.studentId
      } else {
        const children = await getParentChildren(g.session.sub)
        if (!studentId) return fail("VALIDATION_ERROR", "studentId is required", 422)
        if (!isChildOfParent(children, studentId)) return fail("FORBIDDEN", "Not your child", 403)
        targetStudentId = studentId
      }

      const records = await db.gradeRecord.findMany({
        where: { termId, studentId: targetStudentId },
        include: {
          classSubject: {
            include: {
              subject: { select: { id: true, name: true, nameAr: true } },
              classRoom: { select: { id: true, name: true, nameAr: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
      })

      return ok({
        items: records.map((r) => ({
          id: r.id,
          type: r.type,
          score: r.score,
          maxScore: r.maxScore,
          note: r.note,
          subject: { id: r.classSubject.subject.id, name: r.classSubject.subject.name, nameAr: r.classSubject.subject.nameAr },
          classRoom: { id: r.classSubject.classRoom.id, name: r.classSubject.classRoom.name, nameAr: r.classSubject.classRoom.nameAr },
          createdAt: r.createdAt,
        })),
      })
    }

    if (kind === "ADMIN" || kind === "TEACHER") {
      if (!classSubjectId) return fail("VALIDATION_ERROR", "classSubjectId is required", 422)
      const classSubject = await db.classSubject.findUnique({
        where: { id: classSubjectId },
        include: {
          classRoom: { select: { id: true, name: true, nameAr: true } },
          subject: { select: { id: true, name: true, nameAr: true } },
        },
      })
      if (!classSubject) return fail("NOT_FOUND", "Class subject not found", 404)

      if (kind === "TEACHER") {
        const employee = await getTeacherEmployee(g.session.sub)
        if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
        if (classSubject.teacherId !== employee.id) {
          return fail("FORBIDDEN", "You can only view grades for subjects you teach", 403)
        }
      }

      const [roster, records] = await Promise.all([
        db.enrollment.findMany({
          where: { classRoomId: classSubject.classRoomId, status: "ACTIVE" },
          include: { student: { select: { id: true, fullName: true, fullNameAr: true, studentNo: true } } },
          orderBy: { student: { fullName: "asc" } },
        }),
        db.gradeRecord.findMany({
          where: { termId, classSubjectId },
          select: { id: true, studentId: true, type: true, score: true, maxScore: true, note: true },
        }),
      ])
      const byStudent = new Map<string, typeof records>()
      for (const r of records) {
        const list = byStudent.get(r.studentId) ?? []
        list.push(r)
        byStudent.set(r.studentId, list)
      }

      return ok({
        classSubject: {
          id: classSubject.id,
          classRoom: { id: classSubject.classRoom.id, name: classSubject.classRoom.name, nameAr: classSubject.classRoom.nameAr },
          subject: { id: classSubject.subject.id, name: classSubject.subject.name, nameAr: classSubject.subject.nameAr },
        },
        students: roster.map((e) => ({
          studentId: e.student.id,
          studentNo: e.student.studentNo,
          fullName: e.student.fullName,
          fullNameAr: e.student.fullNameAr,
          records: (byStudent.get(e.student.id) ?? []).map((r) => ({
            id: r.id,
            type: r.type,
            score: r.score,
            maxScore: r.maxScore,
            note: r.note,
          })),
        })),
      })
    }

    return fail("FORBIDDEN", "Insufficient permissions", 403)
  })
}

const itemSchema = z.object({
  studentId: z.string().min(1),
  score: z.number().min(0),
  maxScore: z.number().min(1).default(100),
  note: z.string().trim().max(200).optional(),
})

const createSchema = z.object({
  termId: z.string().min(1),
  classSubjectId: z.string().min(1),
  type: z.enum(GRADE_TYPES),
  items: z.array(itemSchema).min(1),
})

/** POST /api/v1/grades — bulk grade entry for a classSubject (grades:manage). */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "grades:manage")
    if (isGuardFailure(g)) return g.response

    const body = createSchema.parse(await req.json())
    const kind = viewerKind(g.session.roles)

    const classSubject = await db.classSubject.findUnique({ where: { id: body.classSubjectId } })
    if (!classSubject) return fail("NOT_FOUND", "Class subject not found", 404)

    const term = await db.term.findUnique({ where: { id: body.termId } })
    if (!term) return fail("NOT_FOUND", "Term not found", 404)

    let enteredById: string | null = null
    if (kind === "TEACHER") {
      const employee = await getTeacherEmployee(g.session.sub)
      if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
      if (classSubject.teacherId !== employee.id) {
        return fail("FORBIDDEN", "You can only enter grades for subjects you teach", 403)
      }
      enteredById = employee.id
    } else if (kind === "ADMIN") {
      enteredById = (await getTeacherEmployee(g.session.sub))?.id ?? null
    } else {
      return fail("FORBIDDEN", "Insufficient permissions", 403)
    }

    // Duplicate studentIds within one request are invalid.
    const seen = new Set<string>()
    const duplicates = new Set<string>()
    for (const item of body.items) {
      if (seen.has(item.studentId)) duplicates.add(item.studentId)
      seen.add(item.studentId)
    }
    if (duplicates.size > 0) {
      return fail("VALIDATION_ERROR", "Duplicate studentId in items", 422, { studentIds: [...duplicates] })
    }

    // Every studentId must be an ACTIVE enrollee of the classSubject's class.
    const roster = await db.enrollment.findMany({
      where: { classRoomId: classSubject.classRoomId, status: "ACTIVE" },
      select: { studentId: true },
    })
    const enrolledIds = new Set(roster.map((e) => e.studentId))
    const notEnrolled = [...new Set(body.items.map((i) => i.studentId).filter((id) => !enrolledIds.has(id)))]
    if (notEnrolled.length > 0) {
      return fail("VALIDATION_ERROR", "Some students are not enrolled in this class", 422, { studentIds: notEnrolled })
    }

    const overMax = body.items.filter((i) => i.score > i.maxScore).map((i) => i.studentId)
    if (overMax.length > 0) {
      return fail("VALIDATION_ERROR", "score cannot exceed maxScore", 422, { studentIds: overMax })
    }

    await db.gradeRecord.createMany({
      data: body.items.map((i) => ({
        termId: body.termId,
        classSubjectId: body.classSubjectId,
        studentId: i.studentId,
        type: body.type,
        score: i.score,
        maxScore: i.maxScore,
        note: i.note ?? null,
        enteredById,
      })),
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "GradeRecord",
      meta: { termId: body.termId, classSubjectId: body.classSubjectId, type: body.type, count: body.items.length },
      ip: getClientIp(req),
    })

    return ok({ created: body.items.length })
  })
}
