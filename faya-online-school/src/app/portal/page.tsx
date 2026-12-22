import Link from "next/link"
import { redirect } from "next/navigation"
import { School, ArrowLeft } from "lucide-react"

import { getSession } from "@/lib/auth/session"
import { db } from "@/lib/prisma"
import { getLocale, getDictionary } from "@/lib/i18n"
import { attendancePercentage } from "@/lib/promotion"
import { PortalClient } from "@/components/app/portal-client"
import { LanguageSwitcher } from "@/components/app/language-switcher"
import { ThemeSwitcher } from "@/components/app/theme-switcher"
import { UserMenu } from "@/components/app/user-menu"


export default async function PortalPage() {
  const session = await getSession()
  if (!session) redirect("/login?next=/portal")

  const locale = await getLocale()
  const dict = getDictionary(locale)
  const p = dict.portal

  // Staff roles use the admin dashboard
  const staffRoles = ["SUPER_ADMIN", "SCHOOL_ADMIN", "PRINCIPAL", "ACADEMIC_MANAGER", "TEACHER", "ACCOUNTANT", "ADMISSION_OFFICER", "HR_MANAGER", "LIBRARIAN", "IT_SUPPORT"]
  const isStudent = session.roles.includes("STUDENT")
  const isParent = session.roles.includes("PARENT")
  if (!isStudent && !isParent) redirect("/admin")

  const since = new Date()
  since.setDate(since.getDate() - 30)

  // ------------------------------------------------ student portal
  if (isStudent) {
    const student = await db.student.findUnique({
      where: { userId: session.sub },
      include: {
        currentClass: { include: { gradeLevel: true, academicYear: true } },
        attendanceRecords: { where: { session: { date: { gte: since } } }, select: { status: true } },
        gradeRecords: { orderBy: { createdAt: "desc" }, take: 10, include: { classSubject: { include: { subject: true } } } },
        submissions: { include: { assignment: { include: { subject: true } } }, orderBy: { assignment: { dueDate: "asc" } }, take: 8 },
      },
    })

    const timetableSlots = student?.currentClassRoomId
      ? await db.timetableSlot.findMany({
          where: { classRoomId: student.currentClassRoomId },
          include: {
            classSubject: {
              include: {
                subject: { select: { name: true, nameAr: true } },
                teacher: { select: { fullName: true, fullNameAr: true } },
              },
            },
          },
          orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
        })
      : []

    const announcements = await db.announcement.findMany({
      where: { audience: { in: ["ALL", "STUDENTS"] } },
      orderBy: [{ pinned: "desc" }, { publishAt: "desc" }],
      take: 4,
    })

    // Same formula as the attendance summary API: attendancePercentage()
    // excludes EXCUSED records from the denominator.
    const attendanceRate = student
      ? attendancePercentage(
          student.attendanceRecords.filter((r) => r.status === "PRESENT" || r.status === "LATE").length,
          student.attendanceRecords.length,
          student.attendanceRecords.filter((r) => r.status === "EXCUSED").length
        )
      : null

    return (
      <PortalShell locale={locale} sessionName={session.name} sessionNameAr={session.nameAr} showAdminLink={false}>
        <PortalClient
          mode="student"
          dict={dict}
          locale={locale}
          data={{
            student: student
              ? {
                  fullName: student.fullName,
                  fullNameAr: student.fullNameAr,
                  studentNo: student.studentNo,
                  className: student.currentClass ? (locale === "ar" ? student.currentClass.nameAr : student.currentClass.name) : null,
                  year: student.currentClass?.academicYear.name ?? null,
                  attendanceRate,
                  grades: student.gradeRecords.map((g) => ({
                    id: g.id,
                    subject: locale === "ar" ? g.classSubject.subject.nameAr : g.classSubject.subject.name,
                    type: g.type,
                    score: g.score,
                    maxScore: g.maxScore,
                  })),
                  assignments: student.submissions.map((s) => ({
                    id: s.id,
                    title: s.assignment.title,
                    subject: locale === "ar" ? s.assignment.subject.nameAr : s.assignment.subject.name,
                    due: s.assignment.dueDate ? s.assignment.dueDate.toISOString() : null,
                    status: s.status,
                  })),
                }
              : null,
            announcements: announcements.map((a) => ({ id: a.id, title: a.title, titleAr: a.titleAr, body: a.body, bodyAr: a.bodyAr, pinned: a.pinned })),
            timetable: timetableSlots.map((s) => ({
              id: s.id,
              dayOfWeek: s.dayOfWeek,
              startTime: s.startTime,
              endTime: s.endTime,
              room: s.room,
              subject: s.classSubject.subject.name,
              subjectAr: s.classSubject.subject.nameAr,
              teacherName: s.classSubject.teacher?.fullName ?? null,
              teacherNameAr: s.classSubject.teacher?.fullNameAr ?? null,
            })),
          }}
        />
      </PortalShell>
    )
  }

  // ------------------------------------------------ parent portal
  const guardian = await db.guardian.findUnique({
    where: { userId: session.sub },
    include: {
      students: {
        include: {
          student: {
            include: {
              currentClass: { include: { gradeLevel: true } },
              attendanceRecords: { where: { session: { date: { gte: since } } }, select: { status: true } },
              gradeRecords: { orderBy: { createdAt: "desc" }, take: 6, include: { classSubject: { include: { subject: true } } } },
              invoices: { select: { total: true, paid: true, status: true } },
            },
          },
        },
      },
    },
  })

  const announcements = await db.announcement.findMany({
    where: { audience: { in: ["ALL", "PARENTS"] } },
    orderBy: [{ pinned: "desc" }, { publishAt: "desc" }],
    take: 4,
  })

  const children = (guardian?.students ?? []).map((link) => {
    const s = link.student
    const total = s.attendanceRecords.length
    const attended = s.attendanceRecords.filter((r) => r.status === "PRESENT" || r.status === "LATE").length
    const excused = s.attendanceRecords.filter((r) => r.status === "EXCUSED").length
    const rate = total > 0 ? attendancePercentage(attended, total, excused) : null
    const outstanding = s.invoices.filter((i) => i.status !== "PAID" && i.status !== "CANCELLED").reduce((sum, i) => sum + (i.total - i.paid), 0)
    return {
      id: s.id,
      fullName: s.fullName,
      fullNameAr: s.fullNameAr,
      studentNo: s.studentNo,
      className: s.currentClass ? (locale === "ar" ? s.currentClass.nameAr : s.currentClass.name) : null,
      attendanceRate: rate,
      outstanding,
      grades: s.gradeRecords.map((g) => ({
        id: g.id,
        subject: locale === "ar" ? g.classSubject.subject.nameAr : g.classSubject.subject.name,
        type: g.type,
        score: g.score,
        maxScore: g.maxScore,
      })),
    }
  })

  return (
    <PortalShell locale={locale} sessionName={session.name} sessionNameAr={session.nameAr} showAdminLink={false}>
      <PortalClient
        mode="parent"
        dict={dict}
        locale={locale}
        data={{
          student: null,
          children,
          announcements: announcements.map((a) => ({ id: a.id, title: a.title, titleAr: a.titleAr, body: a.body, bodyAr: a.bodyAr, pinned: a.pinned })),
        }}
      />
    </PortalShell>
  )
}

function PortalShell({
  children,
  locale,
  sessionName,
  sessionNameAr,
  showAdminLink,
}: {
  children: React.ReactNode
  locale: string
  sessionName: string
  sessionNameAr?: string
  showAdminLink: boolean
}) {
  return (
    <div className="min-h-screen">
      <header className="bg-sidebar flex h-14 items-center gap-3 px-4">
        <Link href="/portal" className="flex items-center gap-2">
          <span className="bg-sidebar-primary text-sidebar-primary-foreground flex size-8 items-center justify-center rounded-lg">
            <School className="size-4" />
          </span>
          <span className="text-sm font-bold text-white">FAYA</span>
        </Link>
        <div className="flex-1" />
        {showAdminLink && (
          <Link href="/admin" className="text-sidebar-foreground hover:text-sidebar-accent-foreground flex items-center gap-1.5 text-xs">
            <ArrowLeft className="size-3.5 rtl:rotate-180" /> Admin
          </Link>
        )}
        <div className="[&_button]:text-sidebar-foreground [&_button:hover]:bg-white/10">
          <LanguageSwitcher />
        </div>
        <div className="[&_button]:text-white [&_button:hover]:bg-white/10">
          <ThemeSwitcher />
        </div>
        <UserMenu user={{ name: sessionName, nameAr: sessionNameAr, email: "", roles: [] }} />
      </header>
      <main className="mx-auto max-w-5xl p-4 md:p-6">{children}</main>
    </div>
  )
}
