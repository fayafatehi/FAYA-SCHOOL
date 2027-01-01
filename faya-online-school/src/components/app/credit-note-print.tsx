// M3: bilingual (EN/AR) printable credit note, done like the receipt. The
// browser's "Save as PDF" produces the official document; the QR box carries
// the public verification URL for /verify/<code>. Server component only.
import QRCode from "qrcode"

import { PrintButton } from "@/components/app/print-button"
import { getDictionary, getLocale } from "@/lib/i18n"
import { formatDateTime, formatMoney } from "@/lib/utils"

export type CreditNotePrintData = {
  creditNo: string
  createdAt: Date | string
  invoiceNo: string
  studentName: string
  studentNameAr?: string | null
  amount: number
  reason: string
  status: string
}

export async function CreditNotePrint({
  note,
  docCode,
  locale,
}: {
  note: CreditNotePrintData
  docCode?: string
  locale?: string
}) {
  const loc = locale ?? (await getLocale())
  const rtl = loc === "ar"
  const dict = getDictionary(rtl ? "ar" : "en")

  const t = {
    school: rtl ? "مدرسة فايا" : "FAYA School",
    schoolAlt: rtl ? "FAYA School" : "مدرسة فايا",
    title: rtl ? "إشعار دائن" : "Credit note",
    docNo: rtl ? "رقم المستند" : "Document No.",
    date: rtl ? "التاريخ" : "Date",
    student: rtl ? "الطالب" : "Student",
    invoiceNo: rtl ? "رقم الفاتورة" : "Invoice No.",
    amount: dict.printDocs.verifyAmount,
    reason: rtl ? "السبب" : "Reason",
    status: rtl ? "الحالة" : "Status",
    print: dict.printDocs.print,
    verifiedByQr: dict.printDocs.verifiedByQr,
    footer: "Issued by FAYA School / صادر عن مدرسة فايا",
    statusText:
      note.status === "APPROVED" ? (rtl ? "معتمد" : "Approved") : note.status === "REJECTED" ? (rtl ? "مرفوض" : "Rejected") : rtl ? "بانتظار الاعتماد" : "Waiting for approval",
    studentText:
      note.studentNameAr && note.studentNameAr !== note.studentName ? `${note.studentName} — ${note.studentNameAr}` : note.studentName,
  }

  const appUrl = process.env.APP_URL ?? "http://localhost:3000"
  const dataUrl = await QRCode.toDataURL(`${appUrl}/verify/${encodeURIComponent(docCode ?? "")}`, {
    errorCorrectionLevel: "M",
    margin: 2,
    width: 320,
    color: { dark: "#14232B", light: "#FFFFFF" },
  })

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
              <span className="font-semibold">{note.creditNo}</span>
            </div>
            <div>
              <span className="text-neutral-500">{t.date}: </span>
              <span className="font-semibold">{formatDateTime(note.createdAt, loc)}</span>
            </div>
            <div dir="auto" className="rtl:text-right">
              <span className="text-neutral-500">{t.student}: </span>
              <span className="font-semibold">{t.studentText}</span>
            </div>
            <div>
              <span className="text-neutral-500">{t.invoiceNo}: </span>
              <span className="font-semibold">{note.invoiceNo}</span>
            </div>
            <div>
              <span className="text-neutral-500">{t.status}: </span>
              <span className="font-semibold">{t.statusText}</span>
            </div>
          </section>

          <section className="mt-4 text-sm">
            <div className="text-neutral-500">{t.reason}</div>
            <div className="mt-1 rounded-md border border-neutral-200 bg-neutral-50 p-3">{note.reason}</div>
          </section>

          <section className="mt-5 rounded-md border border-teal-200 bg-teal-50/50 p-4 text-sm">
            <div className="text-neutral-500">{t.amount}</div>
            <div className="text-2xl font-bold text-teal-800">{formatMoney(note.amount, loc)}</div>
          </section>

          <section className="mt-6 flex flex-col items-center gap-2 border-t border-neutral-200 pt-5 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={dataUrl} alt={dict.printDocs.verifyTitle} className="h-28 w-28" />
            <p className="font-mono text-xs tracking-wide text-neutral-500">{docCode}</p>
            <p className="text-xs text-neutral-500">{t.verifiedByQr}</p>
          </section>

          <footer className="mt-8 text-center text-xs text-neutral-400">{t.footer}</footer>
        </div>
      </div>
    </div>
  )
}
