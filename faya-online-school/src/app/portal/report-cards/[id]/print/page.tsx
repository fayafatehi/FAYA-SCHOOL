// Bilingual (EN/AR) printable report card (P6-15).
// A print-optimized page: the browser's "Save as PDF" produces the official
// document. Access mirrors the report-cards API: students see their own
// published card, parents their child's, teachers their classes, admins all.
import { redirect } from "next/navigation"
import QRCode from "qrcode"

import { db } from "@/lib/prisma"
import { getSession } from "@/lib/auth/session"
import { getLocale } from "@/lib/i18n"
import { hasPortalAdminRole, getTeacherEmployee, getTeacherClassRoomIds } from "@/lib/portal"
import { letterFromPct, gpaFromPct, weightedAverage } from "@/lib/grading"
import { docCode } from "@/lib/verify"
import { PrintButton } from "@/components/app/print-button"

export default async function ReportCardPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSession()
  if (!session) redirect("/login")
  const { id } = await params
  const locale = await getLocale()
  const rtl = locale === "ar"

  const card = await db.reportCard.findUnique({
    where: { id },
    include: {
      term: true,
      student: { select: { id: true, fullName: true, fullNameAr: true, studentNo: true, currentClassRoomId: true } },
    },
  })
  if (!card) redirect("/portal")

  const roles = session.roles
  const isAdmin = hasPortalAdminRole(roles)
  const isTeacher = roles.includes("TEACHER")
  let allowed = isAdmin
  if (!allowed && roles.includes("STUDENT")) {
    const own = await db.student.findUnique({ where: { userId: session.sub }, select: { id: true } })
    allowed = own?.id === card.studentId
  }
  if (!allowed && isTeacher) {
    const employee = await getTeacherEmployee(session.sub)
    const classIds = employee ? await getTeacherClassRoomIds(employee.id) : []
    allowed = !!card.student.currentClassRoomId && classIds.includes(card.student.currentClassRoomId)
  }
  if (!allowed) {
    const children = await db.studentGuardian.findMany({
      where: { guardian: { userId: session.sub } },
      select: { studentId: true },
    })
    allowed = children.some((c) => c.studentId === card.studentId)
  }
  if (!allowed) redirect("/portal")

  // Students and parents can only print published cards.
  if (!isTeacher && !isAdmin && !card.publishedAt) redirect("/portal")

  const records = await db.gradeRecord.findMany({
    where: { studentId: card.studentId, termId: card.termId },
    include: { classSubject: { select: { id: true, weights: true, subject: { select: { name: true, nameAr: true } } } } },
  })

  const bySubject = new Map<
    string,
    { name: string; nameAr: string | null; weights: Record<string, number> | null; records: { type: string; score: number; maxScore: number }[] }
  >()
  for (const r of records) {
    const agg = bySubject.get(r.classSubjectId) ?? {
      name: r.classSubject.subject.name,
      nameAr: r.classSubject.subject.nameAr,
      weights: r.classSubject.weights ? (JSON.parse(r.classSubject.weights) as Record<string, number>) : null,
      records: [],
    }
    agg.records.push({ type: r.type, score: r.score, maxScore: r.maxScore })
    bySubject.set(r.classSubjectId, agg)
  }
  const lines = [...bySubject.entries()].map(([csId, agg]) => {
    const average = Math.round(weightedAverage(agg.records, agg.weights) * 10) / 10
    return {
      id: csId,
      name: agg.name,
      nameAr: agg.nameAr,
      average,
      letter: letterFromPct(average),
    }
  })

  const school = await db.school.findFirst()
  const gpa = gpaFromPct(card.average)

  // Document verification (P8-07): QR encodes the public verify URL
  // /verify/<code> so anyone with the printed copy can check authenticity.
  const reportCode = docCode("REPORT", card.id)
  const appUrl = process.env.APP_URL ?? "http://localhost:3000"
  const qrDataUrl = await QRCode.toDataURL(`${appUrl}/verify/${encodeURIComponent(reportCode)}`, {
    errorCorrectionLevel: "M",
    margin: 2,
    width: 320,
    color: { dark: "#14232B", light: "#FFFFFF" },
  })

  const t = {
    title: rtl ? "شهادة درجات" : "Student Report Card",
    school: rtl ? (school?.nameAr ?? school?.name ?? "FAYA School") : (school?.name ?? "FAYA School"),
    student: rtl ? "الطالب" : "Student",
    studentName: rtl ? (card.student.fullNameAr ?? card.student.fullName) : card.student.fullName,
    studentNo: rtl ? "الرقم المدرسي" : "Student No.",
    term: rtl ? "الفصل الدراسي" : "Term",
    termName: rtl ? (card.term.nameAr ?? card.term.name) : card.term.name,
    subject: rtl ? "المادة" : "Subject",
    average: rtl ? "المتوسط" : "Average",
    grade: rtl ? "التقدير" : "Grade",
    overall: rtl ? "النتيجة النهائية" : "Overall Result",
    totalScore: rtl ? "مجموع الدرجات" : "Total Score",
    averagePct: rtl ? "النسبة المئوية" : "Average %",
    rank: rtl ? "الترتيب" : "Rank",
    gpaLabel: rtl ? "المعدل التراكمي" : "GPA",
    letter: rtl ? "التقدير العام" : "Letter Grade",
    comment: rtl ? "ملاحظات المعلم" : "Teacher's Comments",
    commentText: card.comment ?? (rtl ? "—" : "—"),
    date: rtl ? "تاريخ الإصدار" : "Issued",
    issued: card.publishedAt ? new Date(card.publishedAt).toISOString().slice(0, 10) : "—",
    principal: rtl ? "مدير المدرسة" : "Principal",
    teacher: rtl ? "معلم الصف" : "Homeroom Teacher",
    parent: rtl ? "ولي الأمر" : "Parent / Guardian",
    notPublished: rtl ? "غير منشورة" : "Not published",
    verifiedByQr: rtl ? "امسح رمز QR للتحقق من هذا المستند إلكترونياً" : "Scan the QR code to verify this document online",
  }

  return (
    <div className="min-h-screen bg-neutral-100 px-4 py-8 print:bg-white print:p-0">
      <div className="mx-auto max-w-3xl">
        <div className="mb-4 flex items-center justify-between print:hidden">
          <a href="/portal" className="text-sm text-teal-700 underline">
            ← {rtl ? "العودة إلى البوابة" : "Back to portal"}
          </a>
          <PrintButton label={rtl ? "طباعة / حفظ PDF" : "Print / Save PDF"} />
        </div>

        <div
          dir={rtl ? "rtl" : "ltr"}
          className="rounded-lg border border-neutral-300 bg-white p-8 shadow-sm print:border-0 print:shadow-none"
          style={{ fontFamily: rtl ? "'IBM Plex Sans Arabic', 'Alexandria', sans-serif" : "'Alexandria', sans-serif" }}
        >
          <header className="border-b-2 border-teal-700 pb-4 text-center">
            <h1 className="text-xl font-bold text-teal-800">{t.school}</h1>
            <p className="mt-1 text-lg font-semibold">{t.title}</p>
          </header>

          <section className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
            <div>
              <span className="text-neutral-500">{t.student}: </span>
              <span className="font-semibold">{t.studentName}</span>
            </div>
            <div>
              <span className="text-neutral-500">{t.studentNo}: </span>
              <span className="font-semibold">{card.student.studentNo}</span>
            </div>
            <div>
              <span className="text-neutral-500">{t.term}: </span>
              <span className="font-semibold">{t.termName}</span>
            </div>
          </section>

          <table className="mt-5 w-full border-collapse text-sm">
            <thead>
              <tr className="bg-teal-50 text-left text-teal-900">
                <th className="border border-neutral-300 px-3 py-2">#</th>
                <th className="border border-neutral-300 px-3 py-2">{t.subject}</th>
                <th className="border border-neutral-300 px-3 py-2 text-center">{t.average}</th>
                <th className="border border-neutral-300 px-3 py-2 text-center">{t.grade}</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={l.id} className={i % 2 === 1 ? "bg-neutral-50" : ""}>
                  <td className="border border-neutral-300 px-3 py-2">{i + 1}</td>
                  <td className="border border-neutral-300 px-3 py-2">
                    {l.name}
                    {l.nameAr ? <span className="text-neutral-500"> — {l.nameAr}</span> : null}
                  </td>
                  <td className="border border-neutral-300 px-3 py-2 text-center font-semibold">{l.average.toFixed(1)}</td>
                  <td className="border border-neutral-300 px-3 py-2 text-center">{l.letter}</td>
                </tr>
              ))}
              {lines.length === 0 && (
                <tr>
                  <td colSpan={4} className="border border-neutral-300 px-3 py-3 text-center text-neutral-500">
                    {rtl ? "لا توجد درجات مسجلة" : "No grades recorded"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>

          <section className="mt-5 grid grid-cols-2 gap-3 rounded-md border border-teal-200 bg-teal-50/50 p-4 text-sm sm:grid-cols-5">
            <div>
              <div className="text-neutral-500">{t.totalScore}</div>
              <div className="text-lg font-bold text-teal-800">{card.totalScore ?? "—"}</div>
            </div>
            <div>
              <div className="text-neutral-500">{t.averagePct}</div>
              <div className="text-lg font-bold text-teal-800">{card.average !== null ? card.average.toFixed(1) : "—"}</div>
            </div>
            <div>
              <div className="text-neutral-500">{t.rank}</div>
              <div className="text-lg font-bold text-teal-800">{card.rank ?? "—"}</div>
            </div>
            <div>
              <div className="text-neutral-500">{t.gpaLabel}</div>
              <div className="text-lg font-bold text-teal-800">{card.average !== null ? gpa.toFixed(2) : "—"}</div>
            </div>
            <div>
              <div className="text-neutral-500">{t.letter}</div>
              <div className="text-lg font-bold text-teal-800">{letterFromPct(card.average)}</div>
            </div>
          </section>

          <section className="mt-5">
            <h2 className="text-sm font-semibold text-teal-800">{t.comment}</h2>
            <p className="mt-1 min-h-16 rounded-md border border-neutral-300 p-3 text-sm">{t.commentText}</p>
          </section>

          <section className="mt-6 flex flex-col items-center gap-2 border-t border-neutral-200 pt-5 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qrDataUrl} alt={t.verifiedByQr} className="h-28 w-28" />
            <p className="font-mono text-[11px] tracking-wide text-neutral-500">{reportCode}</p>
            <p className="text-xs text-neutral-500">{t.verifiedByQr}</p>
          </section>

          <footer className="mt-8 grid grid-cols-3 gap-4 text-center text-xs text-neutral-600">
            <div className="border-t border-neutral-400 pt-1">{t.teacher}</div>
            <div className="border-t border-neutral-400 pt-1">{t.principal}</div>
            <div className="border-t border-neutral-400 pt-1">{t.parent}</div>
          </footer>
          <p className="mt-3 text-center text-[11px] text-neutral-400">
            {t.date}: {t.issued}
            {!card.publishedAt ? ` · ${t.notPublished}` : ""}
          </p>
        </div>
      </div>
    </div>
  )
}
