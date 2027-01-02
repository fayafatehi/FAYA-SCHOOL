import Link from "next/link"

import { getLocale } from "@/lib/i18n"

/** U4: a hidden area's page — the school does not use it. Nothing is
 *  deleted: switched on again in Settings, the page is back. */
export default async function AreaOffPage() {
  const locale = await getLocale()
  return (
    <div className="bg-background flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="font-display text-xl font-bold">{locale === "ar" ? "المدرسة لا تستخدم هذه الوحدة" : "The school does not use this area"}</h1>
      <p className="text-muted-foreground text-sm">{locale === "ar" ? "يمكن لمدير المدرسة تشغيلها مرة أخرى من الإعدادات." : "A school administrator can switch it back on in Settings."}</p>
      <Link href="/admin" className="text-primary text-sm underline">{locale === "ar" ? "الرئيسية" : "Dashboard"}</Link>
    </div>
  )
}
