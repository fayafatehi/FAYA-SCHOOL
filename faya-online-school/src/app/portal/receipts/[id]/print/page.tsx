// Bilingual (EN/AR) printable payment receipt (P8-07).
// A print-optimized page: the browser's "Save as PDF" produces the official
// document. Access mirrors the report-card print page: students see receipts
// for their own invoices, guardians for their children's invoices.
import { redirect } from "next/navigation"

import { db } from "@/lib/prisma"
import { getFreshSession } from "@/lib/auth/fresh-session"
import { getLocale } from "@/lib/i18n"
import { docCode } from "@/lib/verify"
import { ownStudentIds } from "@/lib/student-access"
import { getWallets } from "@/lib/wallets"
import { ReceiptPrint } from "@/components/app/receipt-print"

export default async function ReceiptPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getFreshSession()
  if (!session) redirect("/login")
  if (session.mfaSetupRequired) redirect("/portal/security?setup=1")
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
  if (!(await ownStudentIds(session)).includes(invoice.studentId)) redirect("/portal")

  // M2: a wallet payment prints the school's number in that wallet (as the
  // list holds it today).
  const walletNumber = payment.walletName ? ((await getWallets()).find((w) => w.name === payment.walletName)?.number ?? null) : null

  return (
    <ReceiptPrint
      receipt={{
        receiptNo: payment.receiptNo,
        paidAt: payment.paidAt,
        amount: payment.amount,
        method: payment.method,
        reference: payment.reference,
        walletName: payment.walletName,
        walletNumber,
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
