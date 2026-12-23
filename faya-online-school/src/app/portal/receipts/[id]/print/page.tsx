// Bilingual (EN/AR) printable payment receipt (P8-07).
// A print-optimized page: the browser's "Save as PDF" produces the official
// document. Access mirrors the report-card print page: students see receipts
// for their own invoices, guardians for their children's invoices.
import { redirect } from "next/navigation"

import { db } from "@/lib/prisma"
import { getSession } from "@/lib/auth/session"
import { getLocale } from "@/lib/i18n"
import { docCode } from "@/lib/verify"
import { ReceiptPrint } from "@/components/app/receipt-print"

export default async function ReceiptPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSession()
  if (!session) redirect("/login")
  const { id } = await params
  const locale = await getLocale()

  const payment = await db.payment.findUnique({
    where: { id },
    include: {
      invoice: {
        select: {
          invoiceNo: true,
          studentId: true,
          student: { select: { fullName: true, fullNameAr: true } },
        },
      },
    },
  })
  if (!payment) redirect("/portal")

  const invoice = payment.invoice
  let allowed = false
  const own = await db.student.findUnique({ where: { userId: session.sub }, select: { id: true } })
  if (own?.id === invoice.studentId) allowed = true
  if (!allowed) {
    const children = await db.studentGuardian.findMany({
      where: { guardian: { userId: session.sub } },
      select: { studentId: true },
    })
    allowed = children.some((c) => c.studentId === invoice.studentId)
  }
  if (!allowed) redirect("/portal")

  return (
    <ReceiptPrint
      receipt={{
        receiptNo: payment.receiptNo,
        paidAt: payment.paidAt,
        amount: payment.amount,
        method: payment.method,
        reference: payment.reference,
        invoiceNo: invoice.invoiceNo,
        studentName:
          locale === "ar" ? (invoice.student.fullNameAr ?? invoice.student.fullName) : invoice.student.fullName,
        studentNameAr: invoice.student.fullNameAr,
      }}
      docCode={docCode("RECEIPT", payment.id)}
      locale={locale}
    />
  )
}
