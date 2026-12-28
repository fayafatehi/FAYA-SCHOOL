import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowRight } from "lucide-react"

import { db } from "@/lib/prisma"
import { getFreshSession } from "@/lib/auth/fresh-session"
import { getLocale, getDictionary } from "@/lib/i18n"
import { hasPermission } from "@/lib/rbac"
import { staffHasPermission } from "@/lib/student-access"
import { formatDate, formatMoney } from "@/lib/utils"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { GuardiansPanel } from "@/components/app/guardians-panel"
import { HealthCard } from "@/components/app/health-card"
import { InviteButton } from "@/components/app/invite-button"
import { canInvite } from "@/lib/invitations"
import { DocumentsPanel, DisciplinePanel, StatusActions } from "@/components/app/student-documents-discipline"
import { ForbiddenScreen } from "@/components/app/forbidden"


const INVOICE_VARIANT: Record<string, "success" | "warning" | "destructive" | "info" | "secondary"> = {
  PAID: "success",
  PARTIALLY_PAID: "warning",
  ISSUED: "info",
  OVERDUE: "destructive",
  DRAFT: "secondary",
  CANCELLED: "secondary",
}

export default async function StudentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getFreshSession()
  if (!session || !staffHasPermission(session.roles, "students:read")) return <ForbiddenScreen />

  const locale = await getLocale()
  const dict = getDictionary(locale)
  const t = dict.students

  const student = await db.student.findUnique({
    where: { id },
    include: {
      currentClass: { include: { gradeLevel: true } },
      guardians: { include: { guardian: true } },
      enrollments: { include: { classRoom: { include: { gradeLevel: true } }, academicYear: true }, orderBy: { enrolledAt: "desc" } },
      invoices: { orderBy: { issueDate: "desc" } },
    },
  })
  if (!student) notFound()

  const canManageStatus = hasPermission(session.perms, "students:update")
  const canManageDocs = hasPermission(session.perms, "documents:manage")
  const canManageDiscipline = hasPermission(session.perms, "discipline:manage")
  const invoiceTotal = student.invoices.reduce((s, i) => s + i.total, 0)
  const outstanding = student.invoices.reduce((s, i) => s + (i.total - i.paid), 0)

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <Button asChild variant="ghost" size="sm" className="mb-1 -ms-2">
            <Link href="/admin/students">
              <ArrowRight className="size-4 rtl:rotate-180" /> {t.title}
            </Link>
          </Button>
          <h1 className="font-display text-2xl font-bold tracking-tight">
            {locale === "ar" && student.fullNameAr ? student.fullNameAr : student.fullName}
          </h1>
          <p className="text-muted-foreground mt-1 font-mono text-xs" dir="ltr">
            {student.studentNo}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={student.status === "ACTIVE" ? "success" : "secondary"}>
            {t[`st${student.status.charAt(0)}${student.status.slice(1).toLowerCase()}` as keyof typeof t]}
          </Badge>
          {!student.userId && student.status === "ACTIVE" && canInvite(session.perms, "STUDENT") && (
            <InviteButton kind="STUDENT" recordId={student.id} name={locale === "ar" && student.fullNameAr ? student.fullNameAr : student.fullName} />
          )}
          {canManageStatus && <StatusActions studentId={student.id} status={student.status} />}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t.profileTab}</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <Info label={t.gender} value={student.gender === "MALE" ? t.male : t.female} />
            <Info label={t.dob} value={formatDate(student.dateOfBirth, locale)} />
            <Info label={t.classLabel} value={student.currentClass ? (locale === "ar" ? student.currentClass.nameAr : student.currentClass.name) : "—"} />
            <Info label={t.nationality} value={student.nationality ?? "—"} />
            <Info label={t.enrollDate} value={student.enrolledAt ? formatDate(student.enrolledAt, locale) : "—"} />
          </CardContent>
        </Card>

        {hasPermission(session.perms, "health:read") && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t.healthCard}</CardTitle>
            </CardHeader>
            <CardContent>
              <HealthCard
                studentId={student.id}
                canRead
                canManage={hasPermission(session.perms, "health:manage")}
              />
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t.enrollments}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-muted-foreground mb-2 text-xs">
              {t.enrolledIn}: <span className="text-foreground font-medium">{student.currentClass ? (locale === "ar" ? student.currentClass.nameAr : student.currentClass.name) : "—"}</span>
            </div>
            <div className="space-y-2">
              {student.enrollments.map((en) => (
                <div key={en.id} className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm">
                  <span>{locale === "ar" ? en.classRoom.nameAr : en.classRoom.name}</span>
                  <span className="text-muted-foreground text-xs">
                    {en.academicYear.name} · {formatDate(en.enrolledAt, locale)}
                  </span>
                </div>
              ))}
              {student.enrollments.length === 0 && <p className="text-muted-foreground text-sm">{dict.common.noResults}</p>}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent>
            <GuardiansPanel
              studentId={student.id}
              guardians={student.guardians.map((sg) => ({
                id: sg.id,
                guardianId: sg.guardianId,
                isPrimary: sg.isPrimary,
                fullName: sg.guardian.fullName,
                fullNameAr: sg.guardian.fullNameAr,
                relationship: sg.guardian.relationship,
                phone: sg.guardian.phone,
                email: sg.guardian.email,
                occupation: sg.guardian.occupation,
                hasLogin: !!sg.guardian.userId,
                accessBlocked: sg.accessBlocked,
                blockedReason: sg.blockedReason,
              }))}
              canInvite={canInvite(session.perms, "GUARDIAN")}
              canManage={hasPermission(session.perms, "guardians:manage")}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between text-base">
              {t.feesTab}
              <span className="text-muted-foreground text-xs font-normal">
                {t.invoiceTotal}: {formatMoney(invoiceTotal, locale)} · {t.outstanding}: {formatMoney(outstanding, locale)}
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {student.invoices.length === 0 && <p className="text-muted-foreground text-sm">{dict.common.noResults}</p>}
            {student.invoices.map((inv) => (
              <div key={inv.id} className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm">
                <div>
                  <span className="font-mono text-xs" dir="ltr">
                    {inv.invoiceNo}
                  </span>
                  <div className="text-muted-foreground text-xs">
                    {formatDate(inv.issueDate, locale)}
                    {inv.dueDate ? ` → ${formatDate(inv.dueDate, locale)}` : ""}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-medium">{formatMoney(inv.total, locale)}</span>
                  <Badge variant={INVOICE_VARIANT[inv.status] ?? "secondary"}>
                    {dict.finance[`inv${inv.status.charAt(0)}${inv.status.slice(1).toLowerCase().replace("_", "")}` as keyof typeof dict.finance] ?? inv.status}
                  </Badge>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <DocumentsPanel studentId={student.id} canManage={canManageDocs} />
        <DisciplinePanel studentId={student.id} canManage={canManageDiscipline} />
      </div>
    </div>
  )
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-muted-foreground text-xs">{label}</div>
      <div className="mt-0.5 font-medium">{value}</div>
    </div>
  )
}
