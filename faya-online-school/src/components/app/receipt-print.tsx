// Shared bilingual (EN/AR) printable payment receipt (P8-07).
// Server-renderable async component: builds the verification QR from docCode
// with the same technique as the report-card print page (QRCode data URL).
// Used by /portal/receipts/[id]/print and the admin receipt print page —
// server components only (imports "qrcode", which cannot run in the browser).
//
// Props are flexible so both callers compile:
//   docCode | code   — the verification code (one of the two is required)
//   locale?          — defaults to the signed-in user's cookie locale
//   qrDataUrl?       — pre-rendered QR data URL; computed from docCode when absent
import QRCode from "qrcode"

import { PrintButton } from "@/components/app/print-button"
import { getDictionary, getLocale } from "@/lib/i18n"
import { formatDateTime, formatMoney } from "@/lib/utils"

export type ReceiptPrintData = {
  receiptNo: string
  paidAt: Date | string
  amount: number
  method: string
  reference?: string | null
  /** M2: the wallet's name as it was on the day of the payment. */
  walletName?: string | null
  /** M2: the school's number in that wallet — the number money is sent to. */
  walletNumber?: string | null
  invoiceNo: string
  studentName: string
  studentNameAr?: string | null
  studentNo?: string | null
}

// M2: every method has a printed name — MANUAL and ONLINE had none before.
const METHOD_LABELS: Record<string, { en: string; ar: string }> = {
  CASH: { en: "Cash", ar: "نقداً" },
  BANK_TRANSFER: { en: "Bank transfer", ar: "حوالة بنكية" },
  CARD: { en: "Card", ar: "بطاقة" },
  ONLINE: { en: "Online payment", ar: "دفع إلكتروني" },
  MANUAL: { en: "Office payment", ar: "دفع في المكتب" },
  WALLET: { en: "Mobile wallet", ar: "محفظة إلكترونية" },
}

export async function ReceiptPrint({
  receipt,
  docCode,
  code,
  locale,
  qrDataUrl,
}: {
  receipt: ReceiptPrintData
  docCode?: string
  code?: string
  locale?: string
  qrDataUrl?: string
}) {
  const verificationCode = docCode ?? code ?? ""
  const loc = locale ?? (await getLocale())
  const rtl = loc === "ar"
  const dict = getDictionary(rtl ? "ar" : "en")

  const t = {
    school: rtl ? "مدرسة فايا" : "FAYA School",
    schoolAlt: rtl ? "FAYA School" : "مدرسة فايا",
    title: dict.printDocs.receipt,
    docNo: dict.printDocs.verifyNo,
    date: dict.printDocs.verifyIssued,
    student: dict.printDocs.verifyStudent,
    studentNo: rtl ? "الرقم المدرسي" : "Student No.",
    invoiceNo: rtl ? "رقم الفاتورة" : "Invoice No.",
    amount: dict.printDocs.verifyAmount,
    method: rtl ? "طريقة الدفع" : "Payment method",
    wallet: rtl ? "المحفظة" : "Wallet",
    walletSendTo: rtl ? "المحفظة (الرقم المُرسل إليه)" : "Wallet (number sent to)",
    reference: rtl ? "المرجع" : "Reference",
    print: dict.printDocs.print,
    verifiedByQr: dict.printDocs.verifiedByQr,
    footer: "Issued by FAYA School / صادر عن مدرسة فايا",
    issued: formatDateTime(receipt.paidAt, loc),
    amountText: formatMoney(receipt.amount, loc),
    methodText: METHOD_LABELS[receipt.method]?.[rtl ? "ar" : "en"] ?? receipt.method,
    studentText: receipt.studentNameAr && receipt.studentNameAr !== receipt.studentName
      ? `${receipt.studentName} — ${receipt.studentNameAr}`
      : receipt.studentName,
  }

  // QR encodes the in-app document verification URL (same pattern as the
  // attendance check-in QR: APP_URL + /verify/<code> path).
  const appUrl = process.env.APP_URL ?? "http://localhost:3000"
  const dataUrl =
    qrDataUrl ??
    (await QRCode.toDataURL(`${appUrl}/verify/${encodeURIComponent(verificationCode)}`, {
      errorCorrectionLevel: "M",
      margin: 2,
      width: 320,
      color: { dark: "#14232B", light: "#FFFFFF" },
    }))

  return (
    <div className="print-area min-h-screen bg-neutral-100 px-4 py-8 print:bg-white print:p-0">
      <div className="mx-auto max-w-2xl">
        <div className="mb-4 flex items-center justify-end print:hidden">
          <PrintButton label={t.print} />
        </div>

        <div
          dir={rtl ? "rtl" : "ltr"}
          className="rounded-lg border border-neutral-300 bg-white p-8 shadow-sm print:border-0 print:shadow-none"
          style={{ fontFamily: rtl ? "'IBM Plex Sans Arabic', 'Alexandria', sans-serif" : "'Alexandria', sans-serif" }}
        >
          <header className="border-b-2 border-teal-700 pb-4 text-center">
            <h1 className="text-xl font-bold text-teal-800">{t.school}</h1>
            <p className="text-sm text-neutral-500">{t.schoolAlt}</p>
            <p className="mt-1 text-lg font-semibold">{t.title}</p>
          </header>

          <section className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
            <div>
              <span className="text-neutral-500">{t.docNo}: </span>
              <span className="font-semibold">{receipt.receiptNo}</span>
            </div>
            <div>
              <span className="text-neutral-500">{t.date}: </span>
              <span className="font-semibold">{t.issued}</span>
            </div>
            <div className="rtl:text-right" dir="auto">
              <span className="text-neutral-500">{t.student}: </span>
              <span className="font-semibold">{t.studentText}</span>
            </div>
            {receipt.studentNo ? (
              <div>
                <span className="text-neutral-500">{t.studentNo}: </span>
                <span className="font-semibold">{receipt.studentNo}</span>
              </div>
            ) : null}
            <div>
              <span className="text-neutral-500">{t.invoiceNo}: </span>
              <span className="font-semibold">{receipt.invoiceNo}</span>
            </div>
            <div>
              <span className="text-neutral-500">{t.method}: </span>
              <span className="font-semibold">{t.methodText}</span>
            </div>
            {receipt.walletName ? (
              <div>
                <span className="text-neutral-500">{receipt.walletNumber ? t.walletSendTo : t.wallet}: </span>
                <span className="font-semibold">
                  {receipt.walletName}
                  {receipt.walletNumber ? ` · ${receipt.walletNumber}` : ""}
                </span>
              </div>
            ) : null}
            <div>
              <span className="text-neutral-500">{t.reference}: </span>
              <span className="font-semibold">{receipt.reference ?? "—"}</span>
            </div>
          </section>

          <section className="mt-5 rounded-md border border-teal-200 bg-teal-50/50 p-4 text-sm">
            <div className="text-neutral-500">{t.amount}</div>
            <div className="text-2xl font-bold text-teal-800">{t.amountText}</div>
          </section>

          <section className="mt-6 flex flex-col items-center gap-2 border-t border-neutral-200 pt-5 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={dataUrl} alt={dict.printDocs.verifyTitle} className="h-28 w-28" />
            <p className="font-mono text-xs tracking-wide text-neutral-500">{verificationCode}</p>
            <p className="text-xs text-neutral-500">{t.verifiedByQr}</p>
          </section>

          <footer className="mt-8 text-center text-xs text-neutral-400">{t.footer}</footer>
        </div>
      </div>
    </div>
  )
}
