// M3: printable credit note for finance staff (finance:read mirrors the
// receipt print page).
import { notFound, redirect } from "next/navigation"

import { db } from "@/lib/prisma"
import { getFreshSession } from "@/lib/auth/fresh-session"
import { staffHasPermission } from "@/lib/student-access"
import { getLocale } from "@/lib/i18n"
import { docCode } from "@/lib/verify"
import { CreditNotePrint } from "@/components/app/credit-note-print"

export default async function CreditNotePrintPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getFreshSession()
  if (!session || !staffHasPermission(session.roles, "finance:read")) redirect("/login")

  const { id } = await params
  const note = await db.creditNote.findUnique({
    where: { id },
    include: {
      invoice: { select: { invoiceNo: true, student: { select: { fullName: true, fullNameAr: true } } } },
    },
  })
  if (!note) notFound()

  const locale = await getLocale()

  return (
    <CreditNotePrint
      note={{
        creditNo: note.creditNo,
        createdAt: note.createdAt,
        invoiceNo: note.invoice.invoiceNo,
        studentName: locale === "ar" ? (note.invoice.student.fullNameAr ?? note.invoice.student.fullName) : note.invoice.student.fullName,
        studentNameAr: note.invoice.student.fullNameAr,
        amount: note.amount,
        reason: note.reason,
        status: note.status,
      }}
      docCode={docCode("CREDIT_NOTE", note.id)}
      locale={locale}
    />
  )
}
