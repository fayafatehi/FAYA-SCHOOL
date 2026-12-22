"use client"

import { Fragment, useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import { Eye, EyeOff, RefreshCw, ScrollText, Webhook } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PageHeader } from "@/components/app/page-header"
import { useT, useLocale } from "@/components/app/locale-provider"
import { useConfirm } from "@/components/app/confirm"
import { apiRequest } from "@/components/app/api-client"
import { formatDateTime } from "@/lib/utils"

const EVENT_CATALOG = [
  "invoice.created",
  "payment.recorded",
  "invoice.overdue",
  "announcement.created",
  "exam.published",
  "student.admitted",
  "test.ping",
]

interface SubscriptionItem {
  id: string
  name: string
  url: string
  secret: string
  events: string
  isActive: boolean
  createdAt: string
  deliveryCount: number
}

interface DeliveryItem {
  id: string
  event: string
  payload: string
  status: string
  attempts: number
  responseStatus: number | null
  lastError: string | null
  deliveredAt: string | null
  createdAt: string
  subscription: { name: string; url: string }
}

function parseEvents(eventsJson: string): string[] {
  try {
    const events = JSON.parse(eventsJson)
    return Array.isArray(events) ? events : []
  } catch {
    return []
  }
}

function statusVariant(status: string): "success" | "destructive" | "warning" {
  if (status === "SUCCESS") return "success"
  if (status === "FAILED") return "destructive"
  return "warning"
}

function prettyPayload(payload: string): string {
  try {
    return JSON.stringify(JSON.parse(payload), null, 2)
  } catch {
    return payload
  }
}

/** Integrations: outbound webhook subscriptions, signed payloads, delivery log. */
export function WebhooksClient({ canManage }: { canManage: boolean }) {
  const t = useT()
  const wb = t.webhooks
  const confirm = useConfirm()

  const [subscriptions, setSubscriptions] = useState<SubscriptionItem[]>([])
  const [loading, setLoading] = useState(true)

  const loadSubscriptions = useCallback(async () => {
    setLoading(true)
    try {
      const data = await apiRequest<{ items: SubscriptionItem[] }>("/api/v1/webhooks/subscriptions")
      setSubscriptions(data.items)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadSubscriptions()
  }, [loadSubscriptions])

  return (
    <div className="space-y-6" data-testid="webhooks-admin">
      <PageHeader title={wb.title} subtitle={wb.description} />
      <Tabs defaultValue="subscriptions">
        <TabsList className="flex-wrap">
          <TabsTrigger value="subscriptions"><Webhook className="size-4" /> {wb.tabSubscriptions}</TabsTrigger>
          <TabsTrigger value="deliveries"><ScrollText className="size-4" /> {wb.tabDeliveries}</TabsTrigger>
        </TabsList>

        <TabsContent value="subscriptions">
          <SubscriptionsTab
            subscriptions={subscriptions}
            loading={loading}
            reload={loadSubscriptions}
            canManage={canManage}
            confirm={confirm}
          />
        </TabsContent>

        <TabsContent value="deliveries">
          <DeliveriesTab subscriptions={subscriptions} canManage={canManage} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Subscriptions
// ---------------------------------------------------------------------------

interface SubFormState {
  name: string
  url: string
  events: string[]
  eventsAll: boolean
  isActive: boolean
}

function SubscriptionsTab({
  subscriptions,
  loading,
  reload,
  canManage,
  confirm,
}: {
  subscriptions: SubscriptionItem[]
  loading: boolean
  reload: () => Promise<void>
  canManage: boolean
  confirm: ReturnType<typeof useConfirm>
}) {
  const t = useT()
  const wb = t.webhooks
  const [dialog, setDialog] = useState<{ mode: "create" | "edit"; sub?: SubscriptionItem } | null>(null)
  const [form, setForm] = useState<SubFormState>({ name: "", url: "", events: [], eventsAll: true, isActive: true })
  const [freshSecret, setFreshSecret] = useState<{ id: string; secret: string } | null>(null)
  const [secretVisible, setSecretVisible] = useState(false)

  const openCreate = () => {
    setForm({ name: "", url: "", events: [], eventsAll: true, isActive: true })
    setSecretVisible(false)
    setDialog({ mode: "create" })
  }
  const openEdit = (sub: SubscriptionItem) => {
    const events = parseEvents(sub.events)
    const wildcard = events.includes("*")
    setForm({
      name: sub.name,
      url: sub.url,
      events: wildcard ? [] : events,
      eventsAll: wildcard,
      isActive: sub.isActive,
    })
    setSecretVisible(false)
    setDialog({ mode: "edit", sub })
  }

  const toggleEvent = (ev: string) => {
    const next = form.events.includes(ev) ? form.events.filter((e) => e !== ev) : [...form.events, ev]
    setForm({ ...form, events: next, eventsAll: false })
  }
  const toggleAllEvents = (checked: boolean) => {
    setForm({ ...form, eventsAll: checked, events: [] })
  }

  const save = async () => {
    if (!dialog) return
    const payload = {
      name: form.name.trim(),
      url: form.url.trim(),
      events: form.eventsAll ? ["*"] : form.events,
      isActive: form.isActive,
    }
    try {
      if (dialog.mode === "create") {
        const created = await apiRequest<{ id: string; secret: string }>("/api/v1/webhooks/subscriptions", {
          method: "POST",
          body: JSON.stringify(payload),
        })
        // Full secret shown once — revealable again from the edit dialog.
        setFreshSecret({ id: created.id, secret: created.secret })
      } else if (dialog.sub) {
        await apiRequest(`/api/v1/webhooks/subscriptions/${dialog.sub.id}`, { method: "PATCH", body: JSON.stringify(payload) })
      }
      toast.success(wb.saved)
      setDialog(null)
      await reload()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const regenerate = async () => {
    if (!dialog?.sub) return
    try {
      const res = await apiRequest<{ id: string; secret?: string }>(`/api/v1/webhooks/subscriptions/${dialog.sub.id}`, {
        method: "PATCH",
        body: JSON.stringify({ regenerateSecret: true }),
      })
      if (res.secret) {
        setFreshSecret({ id: res.id, secret: res.secret })
        setSecretVisible(true)
      }
      toast.success(wb.saved)
      await reload()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const toggleActive = async (sub: SubscriptionItem, isActive: boolean) => {
    try {
      await apiRequest(`/api/v1/webhooks/subscriptions/${sub.id}`, { method: "PATCH", body: JSON.stringify({ isActive }) })
      await reload()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const ping = async (sub: SubscriptionItem) => {
    try {
      await apiRequest(`/api/v1/webhooks/subscriptions/${sub.id}/ping`, { method: "POST" })
      toast.success(wb.pingSent)
      await reload()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const remove = (sub: SubscriptionItem) => {
    confirm.confirm({
      description: sub.name,
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/webhooks/subscriptions/${sub.id}`, { method: "DELETE" })
          toast.success(wb.deleted)
          await reload()
        } catch (e) {
          toast.error((e as Error).message)
        }
      },
    })
  }

  const revealable = !!dialog?.sub && !!freshSecret && freshSecret.id === dialog.sub.id
  const shownSecret = revealable && secretVisible && freshSecret ? freshSecret.secret : dialog?.sub?.secret ?? ""

  return (
    <div className="space-y-4" data-testid="webhooks-subscriptions">
      {canManage && (
        <div className="flex justify-end">
          <Button onClick={openCreate}>+ {wb.newSubscription}</Button>
        </div>
      )}
      {loading ? (
        <p className="text-muted-foreground text-sm">{t.common.loading}</p>
      ) : subscriptions.length === 0 ? (
        <p className="text-muted-foreground text-sm">{wb.noSubscriptions}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t.common.name}</TableHead>
              <TableHead>{wb.webhookUrl}</TableHead>
              <TableHead>{wb.events}</TableHead>
              <TableHead>{wb.active}</TableHead>
              <TableHead>{wb.tabDeliveries}</TableHead>
              <TableHead>{t.common.actions}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {subscriptions.map((sub) => (
              <TableRow key={sub.id}>
                <TableCell className="font-medium">{sub.name}</TableCell>
                <TableCell><span className="text-muted-foreground block max-w-56 truncate text-xs" dir="ltr">{sub.url}</span></TableCell>
                <TableCell>
                  <div className="flex max-w-64 flex-wrap gap-1">
                    {parseEvents(sub.events).includes("*") ? (
                      <Badge variant="default">{wb.eventsAll}</Badge>
                    ) : (
                      parseEvents(sub.events).map((ev) => (
                        <Badge key={ev} variant="secondary">{ev}</Badge>
                      ))
                    )}
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <Switch checked={sub.isActive} disabled={!canManage} onCheckedChange={(v) => toggleActive(sub, v)} />
                    <Badge variant={sub.isActive ? "success" : "secondary"}>{sub.isActive ? wb.active : wb.inactive}</Badge>
                  </div>
                </TableCell>
                <TableCell><span dir="ltr">{sub.deliveryCount}</span></TableCell>
                <TableCell>
                  {canManage && (
                    <div className="flex gap-1">
                      <Button size="sm" variant="outline" onClick={() => openEdit(sub)}>{t.common.edit}</Button>
                      <Button size="sm" variant="outline" onClick={() => ping(sub)}>{wb.testPing}</Button>
                      <Button size="sm" variant="destructive" onClick={() => remove(sub)}>{t.common.delete}</Button>
                    </div>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <Dialog open={!!dialog} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{dialog?.mode === "create" ? wb.newSubscription : wb.editSubscription}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>{wb.webhookName}</Label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div className="grid gap-1.5">
              <Label>{wb.webhookUrl}</Label>
              <Input dir="ltr" placeholder="https://…" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} />
            </div>
            <div className="grid gap-2">
              <Label>{wb.events}</Label>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="wh-events-all"
                  checked={form.eventsAll || form.events.length === EVENT_CATALOG.length}
                  onCheckedChange={(v) => toggleAllEvents(v === true)}
                />
                <Label htmlFor="wh-events-all" className="font-normal">{wb.eventsAll}</Label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {EVENT_CATALOG.map((ev) => (
                  <div key={ev} className="flex items-center gap-2">
                    <Checkbox
                      id={`wh-event-${ev}`}
                      checked={form.events.includes(ev)}
                      disabled={form.eventsAll}
                      onCheckedChange={() => toggleEvent(ev)}
                    />
                    <Label htmlFor={`wh-event-${ev}`} className="font-normal text-xs" dir="ltr">{ev}</Label>
                  </div>
                ))}
              </div>
              <p className="text-muted-foreground text-xs">{wb.eventsHint}</p>
            </div>
            <div className="flex items-center justify-between rounded-md border px-3 py-2">
              <Label htmlFor="wh-active">{wb.active}</Label>
              <Switch id="wh-active" checked={form.isActive} onCheckedChange={(v) => setForm({ ...form, isActive: v })} />
            </div>
            {dialog?.mode === "edit" && dialog.sub && (
              <div className="grid gap-1.5">
                <Label>{wb.webhookSecret}</Label>
                <div className="flex items-center gap-2">
                  <Input readOnly dir="ltr" className="font-mono text-xs" value={shownSecret} />
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    disabled={!revealable}
                    onClick={() => setSecretVisible(!secretVisible)}
                    aria-label={wb.webhookSecret}
                  >
                    {secretVisible && revealable ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={regenerate}>
                    <RefreshCw className="size-4" /> {wb.regenerateSecret}
                  </Button>
                </div>
                <p className="text-muted-foreground text-xs">{wb.signatureHint}</p>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>{t.common.cancel}</Button>
            <Button onClick={save} disabled={form.name.trim().length < 2 || !form.url.trim().startsWith("https://")}>
              {t.common.save}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {confirm.confirmDialog}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Deliveries
// ---------------------------------------------------------------------------

function DeliveriesTab({ subscriptions, canManage }: { subscriptions: SubscriptionItem[]; canManage: boolean }) {
  const t = useT()
  const wb = t.webhooks
  const { locale } = useLocale()
  const [items, setItems] = useState<DeliveryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [subFilter, setSubFilter] = useState("all")
  const [statusFilter, setStatusFilter] = useState("all")
  const [eventFilter, setEventFilter] = useState("all")
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ page: "1", pageSize: "50" })
      if (subFilter !== "all") params.set("subscriptionId", subFilter)
      if (statusFilter !== "all") params.set("status", statusFilter)
      if (eventFilter !== "all") params.set("event", eventFilter)
      const data = await apiRequest<{ items: DeliveryItem[] }>(`/api/v1/webhooks/deliveries?${params.toString()}`)
      setItems(data.items)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [subFilter, statusFilter, eventFilter])

  useEffect(() => {
    void load()
  }, [load])

  const retry = async (d: DeliveryItem) => {
    try {
      await apiRequest(`/api/v1/webhooks/deliveries/${d.id}/retry`, { method: "POST" })
      toast.success(wb.saved)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="space-y-4" data-testid="webhooks-deliveries">
      <div className="flex flex-wrap items-end gap-2">
        <div className="grid gap-1.5">
          <Label>{t.common.name}</Label>
          <Select value={subFilter} onValueChange={setSubFilter}>
            <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t.common.all}</SelectItem>
              {subscriptions.map((s) => (
                <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label>{t.common.status}</Label>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t.common.all}</SelectItem>
              <SelectItem value="SUCCESS">SUCCESS</SelectItem>
              <SelectItem value="FAILED">FAILED</SelectItem>
              <SelectItem value="PENDING">PENDING</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label>{wb.event}</Label>
          <Select value={eventFilter} onValueChange={setEventFilter}>
            <SelectTrigger className="w-52"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t.common.all}</SelectItem>
              {EVENT_CATALOG.map((ev) => (
                <SelectItem key={ev} value={ev} dir="ltr">{ev}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {loading ? (
        <p className="text-muted-foreground text-sm">{t.common.loading}</p>
      ) : items.length === 0 ? (
        <p className="text-muted-foreground text-sm">{wb.noDeliveries}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t.common.date}</TableHead>
              <TableHead>{t.common.name}</TableHead>
              <TableHead>{wb.event}</TableHead>
              <TableHead>{t.common.status}</TableHead>
              <TableHead>{wb.responseStatus}</TableHead>
              <TableHead>{t.common.actions}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((d) => (
              <Fragment key={d.id}>
                <TableRow>
                  <TableCell>
                    <span className="text-muted-foreground text-xs" dir="ltr">{formatDateTime(d.createdAt, locale)}</span>
                  </TableCell>
                  <TableCell className="max-w-40 truncate font-medium">{d.subscription.name}</TableCell>
                  <TableCell><Badge variant="secondary" dir="ltr">{d.event}</Badge></TableCell>
                  <TableCell>
                    <Badge variant={statusVariant(d.status)}>{d.status}</Badge>
                  </TableCell>
                  <TableCell>
                    <span className="text-xs" dir="ltr">
                      {d.responseStatus ?? "—"} · ×{d.attempts}
                    </span>
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      <Button size="sm" variant="outline" onClick={() => setExpandedId(expandedId === d.id ? null : d.id)}>
                        {wb.payload}
                      </Button>
                      {canManage && d.status === "FAILED" && (
                        <Button size="sm" variant="outline" onClick={() => retry(d)}>{wb.retry}</Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
                {expandedId === d.id && (
                  <TableRow key={`${d.id}-payload`}>                    <TableCell colSpan={6}>
                      <div className="grid gap-2">
                        <div>
                          <p className="text-muted-foreground mb-1 text-xs font-medium">{wb.payload}</p>
                          <pre className="max-h-64 overflow-auto rounded-md bg-muted p-2 text-xs whitespace-pre-wrap" dir="ltr">
                            {prettyPayload(d.payload)}
                          </pre>
                        </div>
                        {d.lastError && (
                          <div>
                            <p className="text-muted-foreground mb-1 text-xs font-medium">{wb.lastError}</p>
                            <p className="text-destructive text-xs" dir="ltr">{d.lastError}</p>
                          </div>
                        )}
                        {d.deliveredAt && (
                          <p className="text-muted-foreground text-xs">
                            {wb.deliveredAt}: <span dir="ltr">{formatDateTime(d.deliveredAt, locale)}</span>
                          </p>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  )
}
