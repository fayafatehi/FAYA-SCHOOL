// M5: bilingual (EN/AR) printable daily closing with two lines for
// signatures. It counts the families' payments and refunds only — the paper
// says so. Access: finance:read staff (mirrors the receipt print page).
import { notFound, redirect } from "next/navigation"

import { db } from "@/lib/prisma"
import { getFreshSession } from "@/lib/auth/fresh-session"
import { staffHasPermission } from "@/lib/student-access"
import { getLocale } from "@/lib/i18n"
import { PrintButton } from "@/components/app/print-button"
import { formatDateTime, formatMoney } from "@/lib/utils"
import { paymentMethodLabel } from "@/lib/payment-methods"

export default async function ClosingPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getFreshSession()
  if (!session || !staffHasPermission(session.roles, "finance:read")) redirect("/login")

  const { id } = await params
  const closing = await db.closing.findUnique({
    where: { id },
    include: {
      lines: { orderBy: [{ method: "asc" }, { walletName: "asc" }] },
      closedBy: { select: { fullName: true } },
      confirmedBy: { select: { fullName: true } },
    },
  })
  if (!closing) notFound()

  const locale = await getLocale()
  const rtl = locale === "ar"
  const money = (v: number) => formatMoney(v, locale)
  const statusText = closing.status === "CONFIRMED" ? (rtl ? "مُعتمد" : "Confirmed") : closing.status === "SENT_BACK" ? (rtl ? "أُعيد للجرد" : "Sent back") : rtl ? "بانتظار الاعتماد" : "Waiting for confirmation"

  return (
    <div className="print-area min-h-screen bg-neutral-100 px-4 py-8 print:bg-white print:p-0">
      <div className="mx-auto max-w-2xl">
        <div className="mb-4 flex items-center justify-end print:hidden">
          <PrintButton label={rtl ? "طباعة / حفظ PDF" : "Print / save as PDF"} />
        </div>

        <div
          dir={rtl ? "rtl" : "ltr"}
          className="rounded-lg border border-neutral-300 bg-white p-8 shadow-sm print:border-0 print:shadow-none"
          style={{ fontFamily: rtl ? "'IBM Plex Sans Arabic', 'Alexandria', sans-serif" : "'Alexandria', sans-serif" }}
        >
          <header className="border-b-2 border-teal-700 pb-4 text-center">
            <h1 className="text-xl font-bold text-teal-800">{rtl ? "مدرسة فايا" : "FAYA School"}</h1>
            <p className="text-sm text-neutral-500">{rtl ? "FAYA School" : "مدرسة فايا"}</p>
            <p className="mt-1 text-lg font-semibold">{rtl ? "جرد اليوم" : "Daily closing"}</p>
          </header>

          <section className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
            <div>
              <span className="text-neutral-500">{rtl ? "رقم الجرد" : "Closing No."}: </span>
              <span className="font-semibold" dir="ltr">{closing.closingNo}</span>
            </div>
            <div>
              <span className="text-neutral-500">{rtl ? "الحالة" : "Status"}: </span>
              <span className="font-semibold">{statusText}</span>
            </div>
            <div>
              <span className="text-neutral-500">{rtl ? "من" : "From"}: </span>
              <span className="font-semibold">{formatDateTime(closing.from, locale)}</span>
            </div>
            <div>
              <span className="text-neutral-500">{rtl ? "إلى" : "To"}: </span>
              <span className="font-semibold">{formatDateTime(closing.to, locale)}</span>
            </div>
            <div>
              <span className="text-neutral-500">{rtl ? "من جرد" : "Counted by"}: </span>
              <span className="font-semibold">{closing.closedBy?.fullName ?? "—"}</span>
            </div>
            <div>
              <span className="text-neutral-500">{rtl ? "اعتمده" : "Confirmed by"}: </span>
              <span className="font-semibold">{closing.confirmedBy?.fullName ?? "—"}</span>
            </div>
          </section>

          <section className="mt-4 text-sm">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b">
                  <th className="px-2 py-1.5 text-start font-medium">{rtl ? "الطريقة" : "Method"}</th>
                  <th className="px-2 py-1.5 text-start font-medium">{rtl ? "عدد الدفعات" : "Payments"}</th>
                  <th className="px-2 py-1.5 text-end font-medium">{rtl ? "مقبوض" : "Received"}</th>
                  <th className="px-2 py-1.5 text-end font-medium">{rtl ? "أُعيد" : "Given back"}</th>
                  <th className="px-2 py-1.5 text-end font-medium">{rtl ? "المتوقع" : "Expected"}</th>
                  <th className="px-2 py-1.5 text-end font-medium">{rtl ? "المعدود" : "Counted"}</th>
                  <th className="px-2 py-1.5 text-end font-medium">{rtl ? "الفرق" : "Difference"}</th>
                </tr>
              </thead>
              <tbody>
                {closing.lines.map((l) => (
                  <tr key={l.id} className="border-b last:border-0">
                    <td className="px-2 py-1.5">
                      {paymentMethodLabel(l.method, locale, l.walletName)}
                    </td>
                    <td className="px-2 py-1.5">{l.countPayments}</td>
                    <td className="px-2 py-1.5 text-end" dir="ltr">{money(l.received)}</td>
                    <td className="px-2 py-1.5 text-end" dir="ltr">{money(l.givenBack)}</td>
                    <td className="px-2 py-1.5 text-end" dir="ltr">{money(l.expected)}</td>
                    <td className="px-2 py-1.5 text-end" dir="ltr">{l.counted === null ? "—" : money(l.counted)}</td>
                    <td className="px-2 py-1.5 text-end" dir="ltr">{l.difference === null ? "—" : money(l.difference)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {closing.note && (
            <section className="mt-3 rounded-md border border-neutral-200 bg-neutral-50 p-3 text-sm">
              <span className="text-neutral-500">{rtl ? "السبب" : "Reason"}: </span>
              {closing.note}
            </section>
          )}
          {closing.sentBackReason && (
            <section className="mt-3 rounded-md border border-neutral-200 bg-neutral-50 p-3 text-sm">
              <span className="text-neutral-500">{rtl ? "سبب طلب العدّ من جديد" : "Why it was counted again"}: </span>
              {closing.sentBackReason}
            </section>
          )}

          <p className="mt-4 rounded-md border border-teal-200 bg-teal-50/50 p-3 text-xs">
            {rtl
              ? "الجرد يعدّ دفعات الأسر ومرتجعاتها فقط — لا المصروفات ولا فكة الصندوق."
              : "The closing counts the families' payments and refunds only — not expenses, and not the change money in the box."}
          </p>

          <section className="mt-8 grid grid-cols-2 gap-8 border-t border-neutral-200 pt-6 text-sm">
            <div>
              <div className="h-14 border-b border-neutral-400" />
              <p className="mt-1 text-center text-neutral-500">{rtl ? "توقيع من جرد" : "The person who counted"}</p>
            </div>
            <div>
              <div className="h-14 border-b border-neutral-400" />
              <p className="mt-1 text-center text-neutral-500">{rtl ? "توقيع من اعتمد" : "The person who confirmed"}</p>
            </div>
          </section>

          <footer className="mt-8 text-center text-xs text-neutral-400">{rtl ? "صادر عن مدرسة فايا" : "Issued by FAYA School / صادر عن مدرسة فايا"}</footer>
        </div>
      </div>
    </div>
  )
}
