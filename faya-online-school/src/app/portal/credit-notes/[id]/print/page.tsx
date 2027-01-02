// M3: the family prints its APPROVED credit notes; one that waits or was
// refused is never reachable here.
import { redirect } from "next/navigation"

import { db } from "@/lib/prisma"
import { getFreshSession } from "@/lib/auth/fresh-session"
import { getLocale } from "@/lib/i18n"
import { docCode } from "@/lib/verify"
import { ownStudentIds } from "@/lib/student-access"
import { CreditNotePrint } from "@/components/app/credit-note-print"

export default async function PortalCreditNotePrintPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getFreshSession()
  if (!session) redirect("/login")
  if (session.mfaSetupRequired) redirect("/portal/security?setup=1")
  const { id } = await params
  const locale = await getLocale()

  const note = await db.creditNote.findUnique({
    where: { id },
    include: {
      invoice: {
        select: { invoiceNo: true, studentId: true, student: { select: { fullName: true, fullNameAr: true } } },
      },
    },
  })
  if (!note) redirect("/portal")
  if (note.status !== "APPROVED") redirect("/portal")
  if (!(await ownStudentIds(session)).includes(note.invoice.studentId)) redirect("/portal")

  return (
    <CreditNotePrint
      note={{
        creditNo: note.creditNo,
        createdAt: note.createdAt,
        invoiceNo: note.invoice.invoiceNo,
        studentName: locale === "ar" ? (note.invoice.student.fullNameAr ?? note.invoice.student.fullName) : note.invoice.student.fullName,
        studentNameAr: note.invoice.student.fullNameAr,
        amount: note.amount,
        status: note.status,
      }}
      docCode={docCode("CREDIT_NOTE", note.id)}
      locale={locale}
    />
  )
}
