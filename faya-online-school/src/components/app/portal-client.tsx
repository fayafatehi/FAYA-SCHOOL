"use client"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import Link from "next/link"
import { QrCode } from "lucide-react"
import { useT, type Dictionary } from "@/components/app/locale-provider"
import { formatDate, formatMoney } from "@/lib/utils"
import { SCHOOL_DAYS } from "@/lib/timetable"

interface GradeRow {
  id: string
  subject: string
  type: string
  score: number
  maxScore: number
}
interface AssignmentRow {
  id: string
  title: string
  subject: string
  due: string | null
  status: string
}
interface TimetableSlotRow {
  id: string
  dayOfWeek: number
  startTime: string
  endTime: string
  room: string | null
  subject: string
  subjectAr: string
  teacherName: string | null
  teacherNameAr: string | null
}
interface ChildRow {
  id: string
  fullName: string
  fullNameAr: string | null
  studentNo: string
  className: string | null
  attendanceRate: number | null
  outstanding: number
  grades: GradeRow[]
}

export function PortalClient({
  mode,
  dict,
  locale,
  data,
}: {
  mode: "student" | "parent"
  dict: Dictionary
  locale: string
  data: {
    student: {
      fullName: string
      fullNameAr: string | null
      studentNo: string
      className: string | null
      year: string | null
      attendanceRate: number | null
      grades: GradeRow[]
      assignments: AssignmentRow[]
    } | null
    timetable?: TimetableSlotRow[]
    children?: ChildRow[]
    announcements: { id: string; title: string; titleAr: string; body: string; bodyAr: string; pinned: boolean }[]
  }
}) {
  const t = useT()
  const p = dict.portal

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight">{p.title}</h1>
        <p className="text-muted-foreground mt-1 text-sm">{p.subtitle}</p>
      </div>

      {/* student mode */}
      {mode === "student" && data.student && (
        <>
          <Card>
            <CardContent className="grid gap-4 sm:grid-cols-3">
              <Info label={p.myInfo} value={locale === "ar" && data.student.fullNameAr ? data.student.fullNameAr : data.student.fullName} sub={data.student.studentNo} />
              <Info label={p.myClass} value={data.student.className ?? p.notEnrolled} sub={data.student.year ?? ""} />
              <Info
                label={p.myAttendanceRate}
                value={data.student.attendanceRate !== null ? `${data.student.attendanceRate}%` : "—"}
                tone={data.student.attendanceRate !== null && data.student.attendanceRate < 85 ? "danger" : "ok"}
              />
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{p.recentGrades}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1.5">
                {data.student.grades.length === 0 ? (
                  <p className="text-muted-foreground text-sm">{dict.common.noResults}</p>
                ) : (
                  data.student.grades.map((g) => (
                    <div key={g.id} className="flex items-center justify-between border-b pb-1.5 text-sm last:border-0">
                      <span className="font-medium">{g.subject}</span>
                      <span className="flex items-center gap-2">
                        <Badge variant="outline">{g.type}</Badge>
                        <span className="font-display font-bold">
                          {g.score}/{g.maxScore}
                        </span>
                      </span>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">{p.assignmentsDue}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1.5">
                {data.student.assignments.length === 0 ? (
                  <p className="text-muted-foreground text-sm">{dict.common.noResults}</p>
                ) : (
                  data.student.assignments.map((a) => (
                    <div key={a.id} className="flex items-center justify-between border-b pb-1.5 text-sm last:border-0">
                      <div className="min-w-0">
                        <div className="truncate font-medium">{a.title}</div>
                        <div className="text-muted-foreground text-xs">
                          {a.subject}
                          {a.due ? ` · ${p.due}: ${formatDate(a.due, locale)}` : ""}
                        </div>
                      </div>
                      <Badge variant={a.status === "GRADED" ? "success" : a.status === "PENDING" ? "warning" : "info"}>{a.status}</Badge>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>

          {/* my timetable (read-only) */}
          {(data.timetable ?? []).length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base">
                  {p.myTimetable}
                  <Button asChild size="sm" variant="outline">
                    <Link href="/check-in">
                      <QrCode className="size-3.5" /> {p.checkIn}
                    </Link>
                  </Button>
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
                {SCHOOL_DAYS.map((day) => {
                  const daySlots = (data.timetable ?? []).filter((s) => s.dayOfWeek === day)
                  return (
                    <div key={day} className="rounded-lg border">
                      <div className="bg-muted/60 rounded-t-lg border-b px-3 py-2 text-xs font-semibold">
                        {dict.timetable[`days${day}` as keyof typeof dict.timetable] as string}
                      </div>
                      <div className="space-y-1.5 p-2">
                        {daySlots.length === 0 && <div className="text-muted-foreground py-2 text-center text-xs">—</div>}
                        {daySlots.map((s) => (
                          <div key={s.id} className="rounded-md border px-2.5 py-1.5">
                            <div className="flex items-baseline justify-between gap-2" dir="ltr">
                              <span className="font-mono text-[11px] font-semibold">
                                {s.startTime}–{s.endTime}
                              </span>
                              {s.room && <span className="text-muted-foreground text-[10px]">{s.room}</span>}
                            </div>
                            <div className="mt-0.5 truncate text-sm font-medium">{locale === "ar" ? s.subjectAr : s.subject}</div>
                            {s.teacherName && (
                              <div className="text-muted-foreground truncate text-[11px]">
                                {locale === "ar" && s.teacherNameAr ? s.teacherNameAr : s.teacherName}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </CardContent>
            </Card>
          )}
        </>
      )}

      {/* parent mode */}
      {mode === "parent" && (
        <>
          {(data.children ?? []).length === 0 ? (
            <p className="text-muted-foreground text-sm">{p.noChildren}</p>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {(data.children ?? []).map((child) => (
                <Card key={child.id}>
                  <CardHeader>
                    <CardTitle className="flex items-center justify-between text-base">
                      <span>{locale === "ar" && child.fullNameAr ? child.fullNameAr : child.fullName}</span>
                      <span className="text-muted-foreground font-mono text-[10px]" dir="ltr">
                        {child.studentNo}
                      </span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="bg-muted rounded-lg py-2">
                        <div className="text-muted-foreground text-[10px]">{p.myClass}</div>
                        <div className="text-sm font-semibold">{child.className ?? "—"}</div>
                      </div>
                      <div className="bg-muted rounded-lg py-2">
                        <div className="text-muted-foreground text-[10px]">{p.attendance}</div>
                        <div className={`text-sm font-bold ${child.attendanceRate !== null && child.attendanceRate < 85 ? "text-destructive" : ""}`}>
                          {child.attendanceRate !== null ? `${child.attendanceRate}%` : "—"}
                        </div>
                      </div>
                      <div className="bg-muted rounded-lg py-2">
                        <div className="text-muted-foreground text-[10px]">{p.outstanding}</div>
                        <div className={`text-sm font-bold ${child.outstanding > 0 ? "text-destructive" : "text-emerald-600"}`}>
                          {formatMoney(child.outstanding, locale)}
                        </div>
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <div className="text-muted-foreground text-xs font-medium">{p.recentGrades}</div>
                      {child.grades.length === 0 ? (
                        <p className="text-muted-foreground text-sm">{dict.common.noResults}</p>
                      ) : (
                        child.grades.map((g) => (
                          <div key={g.id} className="flex items-center justify-between text-sm">
                            <span>{g.subject}</span>
                            <span className="font-display font-semibold">
                              {g.score}/{g.maxScore}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </>
      )}

      {/* announcements shared */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{p.announcements}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {data.announcements.length === 0 ? (
            <p className="text-muted-foreground text-sm">{dict.dashboard.noAnnouncements}</p>
          ) : (
            data.announcements.map((a) => (
              <div key={a.id} className="border-b pb-3 last:border-0 last:pb-0">
                <div className="flex items-center gap-2">
                  <span className="font-medium">{locale === "ar" ? a.titleAr : a.title}</span>
                  {a.pinned && <Badge variant="warning">★</Badge>}
                </div>
                <p className="text-muted-foreground mt-0.5 text-sm">{locale === "ar" ? a.bodyAr : a.body}</p>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function Info({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "ok" | "danger" }) {
  return (
    <div className="bg-muted rounded-lg p-3">
      <div className="text-muted-foreground text-xs">{label}</div>
      <div className={`font-display text-lg font-bold ${tone === "danger" ? "text-destructive" : ""}`}>{value}</div>
      {sub && <div className="text-muted-foreground text-[11px]">{sub}</div>}
    </div>
  )
}
