// Bilingual (EN/AR) printable payment receipt (P8-06/P8-08). The browser's
// "Save as PDF" produces the official document; the QR box carries the public
// verification URL for /verify/<code>. Access: finance:read (mirrors the
// finance pages; portal users use /portal/receipts/[id]/print instead).
import { notFound, redirect } from "next/navigation"

import { db } from "@/lib/prisma"
import { getFreshSession } from "@/lib/auth/fresh-session"
import { staffHasPermission } from "@/lib/student-access"
import { getLocale } from "@/lib/i18n"
import { docCode } from "@/lib/verify"
import { getWallets } from "@/lib/wallets"
import { ReceiptPrint } from "@/components/app/receipt-print"

export default async function ReceiptPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getFreshSession()
  if (!session || !staffHasPermission(session.roles, "finance:read")) redirect("/login")

  const { id } = await params
  const payment = await db.payment.findUnique({
    where: { id },
    select: {
      id: true,
      receiptNo: true,
      amount: true,
      method: true,
      reference: true,
      walletName: true,
      paidAt: true,
      invoice: {
        select: {
          invoiceNo: true,
          student: { select: { fullName: true, fullNameAr: true } },
        },
      },
    },
  })
  if (!payment) notFound()

  const locale = await getLocale()
  // M2: a wallet payment prints the school's number in that wallet.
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
        invoiceNo: payment.invoice.invoiceNo,
        studentName:
          locale === "ar" ? (payment.invoice.student.fullNameAr ?? payment.invoice.student.fullName) : payment.invoice.student.fullName,
        studentNameAr: payment.invoice.student.fullNameAr,
      }}
      docCode={docCode("RECEIPT", payment.id)}
      locale={locale}
    />
  )
}
