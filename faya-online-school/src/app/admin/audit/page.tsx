import { db } from "@/lib/prisma"
import { getSession } from "@/lib/auth/session"
import { getLocale, getDictionary } from "@/lib/i18n"
import { hasPermission } from "@/lib/rbac"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { PageHeader } from "@/components/app/page-header"
import { formatDateTime } from "@/lib/utils"
import { ForbiddenScreen } from "@/components/app/forbidden"

export const instant = false

const ACTION_VARIANT: Record<string, "default" | "destructive" | "secondary" | "success" | "info" | "warning"> = {
  LOGIN: "default",
  LOGIN_FAILED: "destructive",
  MFA_FAILED: "destructive",
  LOGOUT: "secondary",
  CREATE: "success",
  UPDATE: "info",
  DELETE: "destructive",
  EXPORT: "secondary",
  PAYMENT_RECORD: "success",
}

export default async function AuditPage() {
  const session = await getSession()
  if (!session || !hasPermission(session.perms, "audit:read")) return <ForbiddenScreen />

  const locale = await getLocale()
  const dict = getDictionary(locale)
  const a = dict.audit

  const entries = await db.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 150, include: { user: { select: { fullName: true, email: true } } } })

  return (
    <div>
      <PageHeader title={a.title} subtitle={a.subtitle} />

      <Card className="py-0">
        <CardContent className="py-0">
          <div className="w-full overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b">
                  <th className="text-muted-foreground px-3 py-2.5 text-start font-medium">{a.time}</th>
                  <th className="text-muted-foreground px-3 py-2.5 text-start font-medium">{a.action}</th>
                  <th className="text-muted-foreground px-3 py-2.5 text-start font-medium">{a.entity}</th>
                  <th className="text-muted-foreground px-3 py-2.5 text-start font-medium">{a.user}</th>
                  <th className="text-muted-foreground px-3 py-2.5 text-start font-medium">{a.ip}</th>
                  <th className="text-muted-foreground px-3 py-2.5 text-start font-medium">{a.meta}</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id} className="hover:bg-muted/40 border-b last:border-0">
                    <td className="text-muted-foreground px-3 py-2.5 text-xs whitespace-nowrap">{formatDateTime(e.createdAt, locale)}</td>
                    <td className="px-3 py-2.5">
                      <Badge variant={ACTION_VARIANT[e.action] ?? "secondary"}>{e.action}</Badge>
                    </td>
                    <td className="px-3 py-2.5">
                      {e.entity}
                      {e.entityId && <span className="text-muted-foreground ms-1 font-mono text-[10px]">{e.entityId.slice(-6)}</span>}
                    </td>
                    <td className="px-3 py-2.5">
                      {e.user ? (
                        <div>
                          <div className="text-xs font-medium">{e.user.fullName}</div>
                          <div className="text-muted-foreground text-[10px]" dir="ltr">
                            {e.user.email}
                          </div>
                        </div>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="text-muted-foreground px-3 py-2.5 font-mono text-[10px]" dir="ltr">
                      {e.ip ?? "—"}
                    </td>
                    <td className="max-w-48 truncate px-3 py-2.5">
                      <span className="text-muted-foreground font-mono text-[10px]" dir="ltr">
                        {e.meta ?? "—"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
