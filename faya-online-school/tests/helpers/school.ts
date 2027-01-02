/**
 * A small school for tests that need real rows: one class, one teacher and two
 * families. Every text that belongs to the second family contains OTHER, so a
 * test can look for that word in any answer. Import "./test-db" first.
 */
import { readdirSync, readFileSync, mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"

import { db } from "@/lib/prisma"
import { jsonRequest, signInAs } from "./test-db"

export const OTHER = "ZZOTHERFAMILY"
/** Text of the right answer to the exam question. */
export const ANSWER = "ZZRIGHTANSWER"
export const DAY = new Date("2026-12-01T00:00:00")

const UPLOAD_ROOT = path.join(process.cwd(), ".data", "uploads")

async function family(tag: string, base: { schoolId: string; classRoomId: string; yearId: string; termId: string; classSubjectId: string; sessionId: string; assignmentId: string; examId: string }) {
  const studentUserId = await signInAs("STUDENT")
  const parentUserId = await signInAs("PARENT")
  const student = await db.student.create({
    data: {
      schoolId: base.schoolId, userId: studentUserId, studentNo: `NO-${tag}`, fullName: `Child ${tag}`, fullNameAr: `Child ${tag}`,
      gender: "FEMALE", dateOfBirth: DAY, currentClassRoomId: base.classRoomId, address: `Street ${tag}`,
    },
  })
  await db.enrollment.create({ data: { studentId: student.id, classRoomId: base.classRoomId, academicYearId: base.yearId } })
  const guardian = await db.guardian.create({ data: { userId: parentUserId, fullName: `Parent ${tag}`, phone: `+967-${tag}`, email: `${tag.toLowerCase()}@test.local` } })
  await db.studentGuardian.create({ data: { studentId: student.id, guardianId: guardian.id, isPrimary: true } })
  const invoice = await db.invoice.create({ data: { schoolId: base.schoolId, studentId: student.id, invoiceNo: `INV-${tag}`, subtotal: 100, total: 100, paid: 40 } })
  const payment = await db.payment.create({ data: { invoiceId: invoice.id, receiptNo: `RCP-${tag}`, amount: 40, reference: `REF-${tag}` } })
  await db.refund.create({ data: { schoolId: base.schoolId, paymentId: payment.id, amount: 5, reason: `Refund ${tag}` } })
  await db.paymentIntent.create({ data: { schoolId: base.schoolId, invoiceId: invoice.id, amount: 10, method: "BANK_TRANSFER", reference: `TRF-${tag}`, status: "AWAITING_CONFIRMATION" } })
  await db.attendanceRecord.create({ data: { sessionId: base.sessionId, studentId: student.id, status: "ABSENT", note: `Note ${tag}`, absenceReason: `Reason ${tag}`, approvalStatus: "PENDING" } })
  await db.gradeRecord.create({ data: { termId: base.termId, studentId: student.id, classSubjectId: base.classSubjectId, score: 50, note: `Grade ${tag}` } })
  await db.submission.create({ data: { assignmentId: base.assignmentId, studentId: student.id, content: `Homework ${tag}`, submittedAt: DAY, status: "SUBMITTED" } })
  await db.examResult.create({ data: { examId: base.examId, studentId: student.id, score: 1, grade: "A", published: true, answers: JSON.stringify({ answers: { q: `Typed ${tag}` } }), submittedAt: DAY } })
  const card = await db.reportCard.create({ data: { termId: base.termId, studentId: student.id, average: 50, comment: `Card ${tag}`, publishedAt: DAY } })
  const document = await db.studentDocument.create({ data: { studentId: student.id, title: `Passport ${tag}`, fileUrl: ".data/uploads/none.pdf" } })
  await db.disciplineRecord.create({ data: { schoolId: base.schoolId, studentId: student.id, date: DAY, description: `Incident ${tag}` } })
  await db.permissionRequest.create({ data: { schoolId: base.schoolId, studentId: student.id, requestedById: parentUserId, details: `Pickup ${tag}` } })
  // S6.2: every family has a parent-teacher meeting whose reason carries the
  // family's word, so the family-privacy sweep and the blocked-guardian tests
  // see the appointments surface for real.
  const teacherEmployee = await db.employee.findFirst({ where: { userId: { not: null } }, select: { id: true } })
  if (!teacherEmployee) throw new Error("createSchool needs an employee before the families")
  await db.appointment.create({
    data: { schoolId: base.schoolId, teacherId: teacherEmployee.id, parentId: parentUserId, studentId: student.id, preferredAt: new Date(DAY.getTime() + 86400000), reason: `Meeting ${tag}`, status: "PENDING" },
  })

  // C5: every family also has a badge, a portfolio item WITH a real file on
  // disk, and a comment on that item — so the privacy test can check the
  // badge, portfolio, comment and file surfaces for real.
  const badge = await db.badgeDefinition.create({ data: { schoolId: base.schoolId, code: `BADGE_${tag.replace(/[^A-Z]/g, "") || tag}`, name: `Badge ${tag}`, nameAr: `وسام ${tag}` } })
  await db.studentBadge.create({ data: { studentId: student.id, badgeId: badge.id, note: `Badge note ${tag}` } })

  mkdirSync(UPLOAD_ROOT, { recursive: true })
  const storedName = `pf-test-${tag.toLowerCase().replace(/[^a-z0-9]/g, "")}.txt`
  writeFileSync(path.join(UPLOAD_ROOT, storedName), `Portfolio file ${tag}`)
  const item = await db.portfolioItem.create({
    data: {
      studentId: student.id, kind: "PROJECT", title: `Portfolio ${tag}`, titleAr: `ملف ${tag}`,
      description: `Portfolio note ${tag}`, fileUrl: path.join(UPLOAD_ROOT, storedName), fileName: `${tag}-work.txt`,
      date: DAY, createdById: parentUserId,
    },
  })
  const comment = await db.portfolioComment.create({ data: { itemId: item.id, authorId: parentUserId, body: `Comment ${tag}` } })

  // K1: a concern filed by this family's parent about their child, with the
  // family's word in the text — the sweep then checks that no GET route ever
  // shows one family's concern to another.
  const concern = await db.concernReport.create({
    data: {
      schoolId: base.schoolId, referenceNo: (await db.concernReport.count()) + 1,
      reporterUserId: parentUserId, reporterRole: "PARENT", aboutKind: "CHILD", studentId: student.id,
      category: "BULLYING", body: `Concern ${tag}`, state: "RECEIVED",
    },
  })

  return {
    studentUserId, parentUserId, studentId: student.id, guardianId: guardian.id, invoiceId: invoice.id, paymentId: payment.id, cardId: card.id, documentId: document.id,
    badgeId: badge.id, portfolioItemId: item.id, portfolioCommentId: comment.id, portfolioFile: path.join(UPLOAD_ROOT, storedName), concernId: concern.id,
  }
}

export async function createSchool() {
  const school = await db.school.create({ data: { name: "Test school", nameAr: "Test school", code: "T" } })
  const base = { schoolId: school.id }
  const year = await db.academicYear.create({ data: { ...base, name: "Y", nameAr: "Y", startDate: DAY, endDate: DAY, isActive: true } })
  const term = await db.term.create({ data: { academicYearId: year.id, name: "T1", nameAr: "T1", startDate: DAY, endDate: DAY, isActive: true } })
  const grade = await db.gradeLevel.create({ data: { ...base, name: "Grade 1", nameAr: "Grade 1", level: 1 } })
  const room = (name: string) => db.classRoom.create({ data: { ...base, academicYearId: year.id, gradeLevelId: grade.id, name, nameAr: name } })
  const [classRoom, otherClass] = [await room("1A"), await room("1B")]
  const subject = await db.subject.create({ data: { ...base, code: "MATH", name: "Maths", nameAr: "Maths" } })
  const teacher = async (employeeNo: string) => {
    const userId = await signInAs("TEACHER")
    const employee = await db.employee.create({ data: { ...base, userId, employeeNo, fullName: `Teacher ${employeeNo}`, position: "Teacher", hireDate: DAY, isTeacher: true } })
    return { userId, employeeId: employee.id }
  }
  const [teacherA, teacherB] = [await teacher("E1"), await teacher("E2")]
  const classSubject = await db.classSubject.create({ data: { classRoomId: classRoom.id, subjectId: subject.id, teacherId: teacherA.employeeId } })
  const session = await db.attendanceSession.create({ data: { ...base, classRoomId: classRoom.id, date: DAY, note: `Class note ${OTHER}` } })
  await db.expense.create({ data: { ...base, category: "OTHER", description: `Expense ${OTHER}`, amount: 1 } })
  const course = await db.course.create({ data: { ...base, classRoomId: classRoom.id, subjectId: subject.id, teacherId: teacherA.employeeId, title: "Maths course", status: "PUBLISHED" } })

  const assignment = await db.assignment.create({ data: { ...base, classRoomId: classRoom.id, subjectId: subject.id, teacherId: teacherA.employeeId, title: "Homework 1" } })
  const question = await db.questionBank.create({ data: { ...base, subjectId: subject.id, type: "SHORT_ANSWER", text: "What is it?", correctAnswer: ANSWER } })
  const exam = await db.exam.create({
    data: { ...base, termId: term.id, classRoomId: classRoom.id, subjectId: subject.id, title: "Exam 1", examDate: DAY, status: "PUBLISHED", totalScore: 1, questions: { create: [{ questionBankId: question.id }] } },
  })

  const ids = { schoolId: school.id, classRoomId: classRoom.id, yearId: year.id, termId: term.id, classSubjectId: classSubject.id, sessionId: session.id, assignmentId: assignment.id, examId: exam.id }
  const own = await family("OWN", ids)
  const other = await family(OTHER, ids)
  return { ...ids, otherClassId: otherClass.id, gradeLevelId: grade.id, subjectId: subject.id, courseId: course.id, questionId: question.id, teacherA, teacherB, own, other, uploadRoot: UPLOAD_ROOT }
}

export type TestSchool = Awaited<ReturnType<typeof createSchool>>

type Handler = (req: Request, ctx: { params: Promise<never> }) => Promise<Response>

const API = path.resolve(__dirname, "../../src/app/api/v1")

function routeDirs(dir = ""): string[] {
  return readdirSync(path.join(API, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? routeDirs(path.join(dir, e.name)) : e.name === "route.ts" ? [dir] : []
  )
}

/** Every API route that answers GET, as its folder path, e.g. "students/[id]". */
export function getRoutes(): { route: string; GET: Handler }[] {
  return routeDirs()
    .sort()
    .filter((route) => /export async function GET\b/.test(readFileSync(path.join(API, route, "route.ts"), "utf8")))
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    .map((route) => ({ route, GET: (require(path.join(API, route, "route.ts")) as { GET: Handler }).GET }))
}

/** Calls a handler the way Next.js does and returns the status and raw text. */
export async function call(handler: Handler, url: string, opts: { method?: string; body?: unknown; params?: Record<string, string> } = {}) {
  const res = await handler(jsonRequest(url, opts.method, opts.body), { params: Promise.resolve(opts.params ?? {}) as Promise<never> })
  const text = await res.text()
  // U1: the sign-in routes answer with cookies (faya_mfa, a new session) —
  // the tests that play the sign-in flow need them.
  const cookies: Record<string, string> = {}
  for (const raw of res.headers.getSetCookie()) {
    const [pair] = raw.split(";")
    const eq = pair.indexOf("=")
    if (eq > 0) cookies[pair.slice(0, eq)] = pair.slice(eq + 1)
  }
  return { status: res.status, text, data: text.startsWith("{") ? JSON.parse(text).data : undefined, error: text.startsWith("{") ? JSON.parse(text).error : undefined, cookies }
}
