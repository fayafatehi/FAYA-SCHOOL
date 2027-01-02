import { redirect } from "next/navigation"
import { getFreshSession } from "@/lib/auth/fresh-session"
import { getDictionary, getLocale } from "@/lib/i18n"
import { db } from "@/lib/prisma"
import { getStudentScope, getParentChildren } from "@/lib/portal"
import { isRealGatewayConnected } from "@/lib/finance-extras"
import { getWallets } from "@/lib/wallets"
import { invoiceOutstanding } from "@/lib/finance-extras"
import { invoiceInstalmentView } from "@/lib/instalments"
import { PortalPayClient } from "@/components/app/portal-pay-client"

// Phase 8: portal online payments — submit payment intents for unpaid
// invoices (manual / bank transfer / card via the configured gateway).
// Fix task 3: the card option is offered only when a REAL gateway (HTTP
// provider with URL + API key) is configured; bank details alone hide it.
export default async function PortalPayPage() {
  const session = await getFreshSession()
  if (!session) redirect("/login?next=/portal/pay")
  // U4: the school may hide this area — the page says so.
  if ((await import("@/lib/areas")).isAreaOff("/portal/pay", "page", await (await import("@/lib/areas")).hiddenAreas(db))) redirect("/area-off")
  // U1: a role that must set up two-step sign-in lands on the set-up page.
  if (session.mfaSetupRequired) redirect("/portal/security?setup=1")

  const isStudent = session.roles.includes("STUDENT")
  const isParent = session.roles.includes("PARENT")
  if (!isStudent && !isParent) redirect("/admin")

  const studentIds: string[] = []
  const names = new Map<string, { en: string; ar: string | null }>()

  if (isStudent) {
    const scope = await getStudentScope(session.sub)
    if (scope) {
      const student = await db.student.findUnique({
        where: { id: scope.studentId },
        select: { id: true, fullName: true, fullNameAr: true },
      })
      if (student) {
        studentIds.push(student.id)
        names.set(student.id, { en: student.fullName, ar: student.fullNameAr })
      }
    }
  } else {
    const children = await getParentChildren(session.sub)
    for (const c of children) {
      studentIds.push(c.studentId)
      names.set(c.studentId, { en: c.fullName, ar: c.fullNameAr ?? null })
    }
  }

  const invoices = studentIds.length
    ? await db.invoice.findMany({
        where: { studentId: { in: studentIds }, status: { notIn: ["PAID", "CANCELLED", "DRAFT"] } },
        orderBy: { dueDate: "asc" },
        include: { student: { select: { fullName: true, fullNameAr: true } }, instalments: { orderBy: { number: "asc" }, select: { number: true, dueDate: true, amount: true } } },
      })
    : []

  // remaining = total - paid - active intents (PENDING / AWAITING_CONFIRMATION)
  const activeIntentSums = await db.paymentIntent.groupBy({
    by: ["invoiceId"],
    where: { invoiceId: { in: invoices.map((i) => i.id) }, status: { in: ["PENDING", "AWAITING_CONFIRMATION"] } },
    _sum: { amount: true },
  })
  const reserved = new Map(activeIntentSums.map((g) => [g.invoiceId, g._sum.amount ?? 0]))

  // M4: the pay page OFFERS the next open instalment's amount (changeable) —
  // the day begins in the school's time zone.
  const schoolTz = (await db.school.findFirst({ select: { timezone: true } }))?.timezone ?? "Asia/Aden"
  const { schoolDayStart } = await import("@/lib/ai-limits")
  const dayStart = schoolDayStart(new Date(), schoolTz)

  const invoiceRows = invoices
    .map((inv) => {
      const view = invoiceInstalmentView(inv, inv.instalments, dayStart)
      const remaining = Math.max(0, invoiceOutstanding(inv) - (reserved.get(inv.id) ?? 0))
      // The next open part, capped by what is still free after the family's
      // waiting payment requests.
      const nextDueAmount = Math.min(view.nextDueAmount, remaining)
      return {
        id: inv.id,
        invoiceNo: inv.invoiceNo,
        studentName: inv.student.fullName,
        studentNameAr: inv.student.fullNameAr,
        remaining,
        nextDueAmount: view.nextDueDate ? nextDueAmount : null,
        dueDate: (view.nextDueDate ?? inv.dueDate) ? ((view.nextDueDate ?? inv.dueDate) as Date).toISOString() : null,
        status: inv.status,
      }
    })
    .filter((r) => r.remaining > 0)

  const intents = studentIds.length
    ? await db.paymentIntent.findMany({
        where: { invoice: { studentId: { in: studentIds } } },
        orderBy: { createdAt: "desc" },
        take: 20,
        include: { invoice: { select: { invoiceNo: true } } },
      })
    : []

  const intentRows = intents.map((it) => ({
    id: it.id,
    invoiceNo: it.invoice.invoiceNo,
    amount: it.amount,
    method: it.method,
    status: it.status,
    reference: it.reference,
    walletName: it.walletName,
    createdAt: it.createdAt.toISOString(),
  }))

  const t = getDictionary(await getLocale())
  const locale = await getLocale()

  // Card option visibility (fix task 3): a real gateway must be connected.
  const gatewaySetting = await db.setting.findUnique({ where: { key: "finance.gateway" } })
  let gatewayCfg: { provider?: string; gatewayUrl?: string; apiKey?: string } = {}
  try {
    gatewayCfg = (JSON.parse(gatewaySetting?.value ?? "{}") ?? {}) as typeof gatewayCfg
  } catch {
    // malformed setting behaves like no gateway
  }
  const cardEnabled = isRealGatewayConnected(gatewayCfg)

  // M2: the school's ACTIVE wallets — the family picks one and sees the
  // school's number to send to. Inactive or unknown wallets are refused by
  // the intents API.
  const wallets = (await getWallets()).filter((w) => w.active)

  return <PortalPayClient dict={t} locale={locale} invoices={invoiceRows} intents={intentRows} cardEnabled={cardEnabled} wallets={wallets} />
}
