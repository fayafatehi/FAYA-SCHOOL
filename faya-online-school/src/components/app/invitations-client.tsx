"use client"

import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"

import { apiRequest } from "@/components/app/api-client"
import { useConfirm } from "@/components/app/confirm"
import { useLocale, useT } from "@/components/app/locale-provider"
import { PageHeader } from "@/components/app/page-header"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { formatDate, interpolate } from "@/lib/utils"

interface Name {
  fullName: string
  fullNameAr: string | null
}

interface Row extends Name {
  id: string
  kind: "STUDENT" | "GUARDIAN" | "EMPLOYEE"
  status: "PENDING" | "AWAITING_APPROVAL"
  expired: boolean
  expiresAt: string
  children: Name[]
  invitedBy: string | null
  login: { fullName: string; email: string; isNew: boolean; children: Name[] } | null
}

export function InvitationsClient() {
  const t = useT()
  const i = t.invitations
  const { locale } = useLocale()
  const { confirm, confirmDialog } = useConfirm()
  const [rows, setRows] = useState<Row[] | null>(null)

  const load = useCallback(async () => {
    try {
      setRows((await apiRequest<{ items: Row[] }>("/api/v1/invitations")).items)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t.common.errorGeneric)
    }
  }, [t])

  useEffect(() => {
    void load()
  }, [load])

  async function decide(id: string, action: "REVOKE" | "APPROVE" | "DECLINE") {
    try {
      await apiRequest(`/api/v1/invitations/${id}`, { method: "PATCH", body: JSON.stringify({ action }) })
      toast.success(t.common.saved)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t.common.errorGeneric)
    }
    await load()
  }

  const nameOf = (n: Name) => (locale === "ar" && n.fullNameAr) || n.fullName
  const names = (list: Name[]) => list.map(nameOf).join(locale === "ar" ? "، " : ", ")
  const kinds = { STUDENT: i.kindStudent, GUARDIAN: i.kindGuardian, EMPLOYEE: i.kindEmployee }
  const waiting = rows?.filter((r) => r.status === "AWAITING_APPROVAL") ?? []
  const open = rows?.filter((r) => r.status === "PENDING") ?? []

  return (
    <div className="space-y-6">
      <PageHeader title={i.title} subtitle={i.subtitle} />

      <Card data-testid="parents-waiting">
        <CardHeader>
          <CardTitle className="text-base">{i.waitingTitle}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {rows && waiting.length === 0 && <p className="text-muted-foreground text-sm">{i.waitingNone}</p>}
          {waiting.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2">
              <div className="min-w-0 space-y-0.5 text-sm">
                <p className="font-medium">
                  {nameOf(r)} <span className="text-muted-foreground font-normal">· {interpolate(i.childrenOf, { names: names(r.children) })}</span>
                </p>
                {r.login && (
                  <p className="text-muted-foreground">
                    {r.login.isNew ? i.loginNew : interpolate(i.loginOld, { name: r.login.fullName })} <span dir="ltr">{r.login.email}</span>
                  </p>
                )}
                {r.login && r.login.children.length > 0 && <p className="text-muted-foreground">{interpolate(i.loginHasChildren, { names: names(r.login.children) })}</p>}
              </div>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => confirm({ title: i.approveTitle, confirmLabel: i.approve, description: interpolate(i.approveConfirm, { name: nameOf(r), names: names(r.children) }), onConfirm: () => decide(r.id, "APPROVE") })}>
                  {i.approve}
                </Button>
                <Button size="sm" variant="outline" onClick={() => decide(r.id, "DECLINE")}>
                  {i.decline}
                </Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{i.openTitle}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {rows && open.length === 0 && <p className="text-muted-foreground text-sm">{i.openNone}</p>}
          {open.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2">
              <div className="min-w-0 space-y-0.5 text-sm">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {nameOf(r)} <Badge variant="outline">{kinds[r.kind]}</Badge>
                </p>
                <p className="text-muted-foreground">
                  {r.expired ? i.expired : interpolate(i.worksUntil, { date: formatDate(r.expiresAt, locale) })}
                  {r.invitedBy && ` · ${interpolate(i.invitedBy, { name: r.invitedBy })}`}
                </p>
              </div>
              <Button size="sm" variant="outline" onClick={() => decide(r.id, "REVOKE")}>
                {i.withdraw}
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>
      {confirmDialog}
    </div>
  )
}
