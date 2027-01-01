// Role-aware portal dashboard payload (TEACHER > STUDENT > PARENT precedence;
// a session may hold several roles — matches /portal page.tsx).
import { db } from "@/lib/prisma"
import { invoiceOutstanding } from "@/lib/finance-extras"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { attendancePercentage } from "@/lib/promotion"
import {
  getTeacherEmployee,
  getTeacherClassRoomIds,
  getParentChildren,
  activeClassForStudent,
} from "@/lib/portal"

/** GET /api/v1/portal/summary */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "dashboard:read")
    if (isGuardFailure(g)) return g.response

    const userId = g.session.sub
    const roles = g.session.roles
    const now = new Date()

    // M5: a session may hold several roles (a teacher who is also a parent).
    // ?as=parent / ?as=student pick the view explicitly — allowed only when
    // the person really has that role, else 403. Without the parameter the
    // answers are exactly as before (TEACHER > STUDENT > PARENT precedence).
    const asParam = (new URL(req.url).searchParams.get("as") ?? "").trim().toLowerCase()
    if (asParam && asParam !== "parent" && asParam !== "student") {
      return fail("VALIDATION_ERROR", "Unsupported as parameter", 422)
    }
    if (asParam === "parent" && !roles.includes("PARENT")) {
      return fail("FORBIDDEN", "This account has no parent role", 403)
    }
    if (asParam === "student" && !roles.includes("STUDENT")) {
      return fail("FORBIDDEN", "This account has no student role", 403)
    }
    const view = asParam
      ? asParam
      : roles.includes("TEACHER")
        ? "teacher"
        : roles.includes("STUDENT")
          ? "student"
          : roles.includes("PARENT")
            ? "parent"
            : "admin"

    const [unreadMessages, unreadNotifications] = await Promise.all([
      db.message.count({ where: { recipientId: userId, readAt: null } }),
      db.notification.count({ where: { userId, readAt: null } }),
    ])

    // ------------------------------------------------------------ TEACHER
    if (view === "teacher") {
      const employee = await getTeacherEmployee(userId)
      const classIds = employee ? await getTeacherClassRoomIds(employee.id) : []

      const [classes, todayLessons, ungradedCount, pendingAppointments] = await Promise.all([
        classIds.length
          ? db.classRoom.findMany({
              where: { id: { in: classIds } },
              select: {
                id: true,
                name: true,
                nameAr: true,
                homeroomTeacherId: true,
                _count: { select: { enrollments: { where: { status: "ACTIVE" } } } },
              },
              orderBy: { name: "asc" },
            })
          : Promise.resolve([]),
        // dayOfWeek follows the timetable convention: 0 = Sunday (JS getDay()).
        classIds.length
          ? db.timetableSlot.findMany({
              where: { classRoomId: { in: classIds }, dayOfWeek: now.getDay() },
              include: {
                classRoom: { select: { name: true, nameAr: true } },
                classSubject: { include: { subject: { select: { name: true, nameAr: true } } } },
              },
              orderBy: { startTime: "asc" },
            })
          : Promise.resolve([]),
        classIds.length
          ? db.submission.count({
              where: { score: null, submittedAt: { not: null }, assignment: { classRoomId: { in: classIds } } },
            })
          : Promise.resolve(0),
        employee
          ? db.appointment.count({ where: { teacherId: employee.id, status: "PENDING" } })
          : Promise.resolve(0),
      ])

      return ok({
        role: "TEACHER",
        teacher: employee
          ? { id: employee.id, fullName: employee.fullName, fullNameAr: employee.fullNameAr }
          : null,
        classes: classes.map((c) => ({
          id: c.id,
          name: c.name,
          nameAr: c.nameAr,
          studentCount: c._count.enrollments,
          isHomeroom: employee != null && c.homeroomTeacherId === employee.id,
        })),
        todayLessons: todayLessons.map((s) => ({
          classRoom: { name: s.classRoom.name, nameAr: s.classRoom.nameAr },
          subject: { name: s.classSubject.subject.name, nameAr: s.classSubject.subject.nameAr },
          startTime: s.startTime,
          endTime: s.endTime,
          dayOfWeek: s.dayOfWeek,
        })),
        ungradedCount,
        pendingAppointments,
        unreadMessages,
        unreadNotifications,
      })
    }

    // ------------------------------------------------------------ STUDENT
    // Checked BEFORE PARENT so a STUDENT+PARENT session gets the student
    // payload (page.tsx renders StudentPortal first for the same precedence).
    if (view === "student") {
      const student = await db.student.findUnique({
        where: { userId },
        select: { id: true, fullName: true, fullNameAr: true, studentNo: true },
      })

      if (!student) {
        return ok({
          role: "STUDENT",
          student: null,
          classRoom: null,
          unreadMessages,
          unreadNotifications,
          attendanceRate: null,
          upcomingAssignments: [],
          upcomingExams: [],
          recentGrades: [],
        })
      }

      const classRoom = await activeClassForStudent(student.id)

      const since30 = new Date(now)
      since30.setDate(since30.getDate() - 30)

      const [last30Records, assignments, exams, grades] = await Promise.all([
        db.attendanceRecord.findMany({
          where: { studentId: student.id, session: { date: { gte: since30 } } },
          select: { status: true },
        }),
        classRoom
          ? db.assignment.findMany({
              // R7: DRAFT homework is never shown to families.
              where: { classRoomId: classRoom.id, status: { not: "DRAFT" }, dueDate: { gte: now } },
              orderBy: { dueDate: "asc" },
              take: 5,
              include: {
                subject: { select: { name: true, nameAr: true } },
                submissions: {
                  where: { studentId: student.id },
                  select: { status: true, submittedAt: true, score: true },
                },
              },
            })
          : Promise.resolve([]),
        classRoom
          ? db.exam.findMany({
              where: {
                classRoomId: classRoom.id,
                examDate: { gte: now },
                status: { in: ["SCHEDULED", "PUBLISHED"] },
              },
              orderBy: { examDate: "asc" },
              take: 5,
              include: { subject: { select: { name: true, nameAr: true } } },
            })
          : Promise.resolve([]),
        db.gradeRecord.findMany({
          where: { studentId: student.id },
          orderBy: { createdAt: "desc" },
          take: 5,
          include: { classSubject: { include: { subject: { select: { name: true, nameAr: true } } } } },
        }),
      ])

      const attended = last30Records.filter((r) => r.status === "PRESENT" || r.status === "LATE").length
      const excused = last30Records.filter((r) => r.status === "EXCUSED").length

      return ok({
        role: "STUDENT",
        student: { fullName: student.fullName, fullNameAr: student.fullNameAr, studentNo: student.studentNo },
        classRoom: classRoom ? { id: classRoom.id, name: classRoom.name, nameAr: classRoom.nameAr } : null,
        unreadMessages,
        unreadNotifications,
        attendanceRate: attendancePercentage(attended, last30Records.length, excused),
        upcomingAssignments: assignments.map((a) => ({
          id: a.id,
          title: a.title,
          titleAr: a.titleAr,
          dueDate: a.dueDate,
          maxScore: a.maxScore,
          subject: { name: a.subject.name, nameAr: a.subject.nameAr },
          mySubmission: a.submissions[0]
            ? {
                status: a.submissions[0].status,
                submittedAt: a.submissions[0].submittedAt,
                score: a.submissions[0].score,
              }
            : null,
        })),
        upcomingExams: exams.map((e) => ({
          id: e.id,
          title: e.title,
          titleAr: e.titleAr,
          type: e.type,
          examDate: e.examDate,
          durationMin: e.durationMin,
          totalScore: e.totalScore,
          subject: { name: e.subject.name, nameAr: e.subject.nameAr },
        })),
        recentGrades: grades.map((gr) => ({
          id: gr.id,
          type: gr.type,
          score: gr.score,
          maxScore: gr.maxScore,
          createdAt: gr.createdAt,
          subject: { name: gr.classSubject.subject.name, nameAr: gr.classSubject.subject.nameAr },
        })),
      })
    }

    // ------------------------------------------------------------- PARENT
    if (view === "parent") {
      const children = await getParentChildren(userId)

      const since30 = new Date(now)
      since30.setDate(since30.getDate() - 30)
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)

      const enriched = await Promise.all(
        children.map(async (child) => {
          const [openInvoices, monthAbsences, last30Records, assignments, grades] = await Promise.all([
            // Same convention as the finance routes / portal page: only unpaid,
            // non-cancelled invoices count toward the outstanding balance.
            db.invoice.findMany({
              where: { studentId: child.studentId, status: { notIn: ["PAID", "CANCELLED", "DRAFT"] } },
              select: { total: true, paid: true, credited: true, refunded: true },
            }),
            db.attendanceRecord.count({
              where: { studentId: child.studentId, status: "ABSENT", session: { date: { gte: monthStart } } },
            }),
            db.attendanceRecord.findMany({
              where: { studentId: child.studentId, session: { date: { gte: since30 } } },
              select: { status: true },
            }),
            child.classRoomId
              ? db.assignment.findMany({
                  // R7: DRAFT homework is never shown to families.
                  where: { classRoomId: child.classRoomId, status: { not: "DRAFT" }, dueDate: { gte: now } },
                  orderBy: { dueDate: "asc" },
                  take: 3,
                  include: {
                    subject: { select: { name: true, nameAr: true } },
                    submissions: {
                      where: { studentId: child.studentId },
                      select: { status: true, submittedAt: true, score: true },
                    },
                  },
                })
              : Promise.resolve([]),
            db.gradeRecord.findMany({
              where: { studentId: child.studentId },
              orderBy: { createdAt: "desc" },
              take: 3,
              include: { classSubject: { include: { subject: { select: { name: true, nameAr: true } } } } },
            }),
          ])

          const attended = last30Records.filter((r) => r.status === "PRESENT" || r.status === "LATE").length
          const excused = last30Records.filter((r) => r.status === "EXCUSED").length

          return {
            ...child,
            // M3: the owed amount follows the ONE rule.
            outstandingBalance: openInvoices.reduce((sum, i) => sum + invoiceOutstanding(i), 0),
            absenceCountThisMonth: monthAbsences,
            attendanceRate: attendancePercentage(attended, last30Records.length, excused),
            upcomingAssignments: assignments.map((a) => ({
              id: a.id,
              title: a.title,
              titleAr: a.titleAr,
              dueDate: a.dueDate,
              subject: { name: a.subject.name, nameAr: a.subject.nameAr },
              mySubmission: a.submissions[0]
                ? {
                    studentId: child.studentId,
                    status: a.submissions[0].status,
                    submittedAt: a.submissions[0].submittedAt,
                    score: a.submissions[0].score,
                  }
                : null,
            })),
            recentGrades: grades.map((gr) => ({
              id: gr.id,
              type: gr.type,
              score: gr.score,
              maxScore: gr.maxScore,
              createdAt: gr.createdAt,
              subject: { name: gr.classSubject.subject.name, nameAr: gr.classSubject.subject.nameAr },
            })),
          }
        })
      )

      return ok({
        role: "PARENT",
        children: enriched,
        unreadMessages,
        unreadNotifications,
      })
    }

    // Admin-family / other staff: minimal payload (they use the admin dashboard).
    return ok({ role: "ADMIN", unreadMessages, unreadNotifications })
  })
}
