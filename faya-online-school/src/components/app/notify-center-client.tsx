"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { History, LayoutTemplate, Megaphone } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/app/page-header"
import { useT, useLocale } from "@/components/app/locale-provider"
import { useConfirm } from "@/components/app/confirm"
import { apiRequest } from "@/components/app/api-client"

import type { Audience, BroadcastChannel } from "@/lib/notify-audience"

interface ClassOption {
  id: string
  name: string
  nameAr: string | null
}

interface TemplateItem {
  id: string
  code: string
  name: string
  channel: string
  subjectEn: string | null
  subjectAr: string | null
  bodyEn: string
  bodyAr: string
  variables: string[]
  isSystem: boolean
}

interface DeliveryItem {
  id: string
  channel: string
  provider: string
  // U2: masked — a phone's last three digits, an e-mail's first letter and domain.
  recipientMasked: string | null
  kind: string
  templateCode: string | null
  subject: string | null
  status: string
  reason: string | null
  error: string | null
  attempts: number
  sentAt: string | null
  createdAt: string
  userName: string | null
}

interface BroadcastPreview {
  total: number
  sample: { name: string; channelContacts: Record<string, boolean> }[]
  perChannel: Record<string, number>
}

interface BroadcastResult {
  inApp: number
  deliveries: number
  skipped: number
  total: number
}

const AUDIENCES: Audience[] = ["ALL_STAFF", "ALL_PARENTS", "ALL_STUDENTS", "CLASS"]
const FORM_CHANNELS: BroadcastChannel[] = ["IN_APP", "EMAIL", "SMS", "WHATSAPP"]
const TEMPLATE_CHANNELS = ["ANY", "EMAIL", "SMS", "WHATSAPP", "PUSH"]
const DELIVERY_STATUSES = ["QUEUED", "SENT", "SIMULATED", "FAILED"]

const SAMPLE_VAR_VALUES: Record<string, string> = {
  studentName: "Ahmed Hassan",
  parentName: "Khalid Al-Farsi",
  className: "Grade 5 - A",
  amount: "250",
  date: "2026-01-15",
  school: "FAYA Online School",
}

/** Client-side {{var}} renderer — kept local so the server notify lib stays out of the bundle. */
function renderTemplateText(text: string, vars: Record<string, string>): string {
  return text.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_m, key: string) => vars[key] ?? "")
}

function refName(locale: string, item: { name: string; nameAr: string | null } | null | undefined): string {
  if (!item) return "—"
  return locale === "ar" && item.nameAr ? item.nameAr : item.name
}

function statusVariant(status: string): "success" | "secondary" | "warning" | "destructive" | "outline" {
  if (status === "SENT" || status === "DELIVERED" || status === "READ") return "success"
  if (status === "SIMULATED") return "secondary"
  if (status === "QUEUED" || status === "SENDING") return "warning"
  if (status === "UNKNOWN" || status === "EXPIRED" || status === "CANCELLED") return "outline"
  return "destructive"
}

function statusLabel(nc: ReturnType<typeof useT>["notifyCenter"], status: string): string {
  switch (status) {
    case "QUEUED": return nc.statusQueued
    case "SENDING": return nc.statusSending
    case "SENT": return nc.statusSent
    case "DELIVERED": return nc.statusDelivered
    case "READ": return nc.statusRead
    case "SIMULATED": return nc.statusSimulated
    case "FAILED": return nc.statusFailed
    case "UNKNOWN": return nc.statusUnknown
    case "EXPIRED": return nc.statusExpired
    case "CANCELLED": return nc.statusCancelled
    default: return status
  }
}

function channelLabel(nc: ReturnType<typeof useT>["notifyCenter"], channel: string): string {
  if (channel === "IN_APP") return nc.channelInApp
  if (channel === "EMAIL") return nc.channelEmail
  if (channel === "SMS") return nc.channelSms
  if (channel === "WHATSAPP") return nc.channelWhatsapp
  return channel
}

/** Phase 8 admin: broadcast composer, bilingual templates, delivery history. */
export function NotifyCenterClient({ canSend, classes }: { canSend: boolean; classes: ClassOption[] }) {
  const t = useT()
  const nc = t.notifyCenter
  const confirm = useConfirm()

  return (
    <div className="space-y-6" data-testid="notify-center">
      <PageHeader title={nc.title} subtitle={nc.description} />
      <Tabs defaultValue="broadcast">
        <TabsList className="flex-wrap">
          <TabsTrigger value="broadcast"><Megaphone className="size-4" /> {nc.tabBroadcast}</TabsTrigger>
          <TabsTrigger value="templates"><LayoutTemplate className="size-4" /> {nc.tabTemplates}</TabsTrigger>
          <TabsTrigger value="history"><History className="size-4" /> {nc.tabHistory}</TabsTrigger>
        </TabsList>

        <TabsContent value="broadcast">
          <BroadcastTab classes={classes} canSend={canSend} confirm={confirm} />
        </TabsContent>

        <TabsContent value="templates">
          <TemplatesTab canSend={canSend} confirm={confirm} />
        </TabsContent>

        <TabsContent value="history">
          <HistoryTab />
        </TabsContent>
      </Tabs>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Broadcast composer
// ---------------------------------------------------------------------------

function BroadcastTab({
  classes,
  canSend,
  confirm,
}: {
  classes: ClassOption[]
  canSend: boolean
  confirm: ReturnType<typeof useConfirm>
}) {
  const t = useT()
  const nc = t.notifyCenter
  const { locale } = useLocale()
  // U2: one id per broadcast message — made when the composer opens a new
  // message, reused across preview and send.
  const messageIdRef = useRef<string>(crypto.randomUUID())
  const [messageId, setMessageId] = useState<string | null>(null)
  const [form, setForm] = useState({
    audience: "ALL_STAFF" as Audience,
    classRoomId: "",
    subject: "",
    messageEn: "",
    messageAr: "",
    channels: ["IN_APP"] as BroadcastChannel[],
    emergency: false,
  })
  const [preview, setPreview] = useState<BroadcastPreview | null>(null)
  const [busy, setBusy] = useState(false)

  const toggleChannel = (channel: BroadcastChannel, on: boolean) => {
    setForm((f) => ({
      ...f,
      channels: on ? [...new Set([...f.channels, channel])] : f.channels.filter((c) => c !== channel),
    }))
  }

  const canSubmit =
    form.messageEn.trim().length >= 3 &&
    form.messageAr.trim().length >= 3 &&
    form.channels.length > 0 &&
    (form.audience !== "CLASS" || !!form.classRoomId)

  // U2: one id per message, made here once — the outbox dedupes on it, so a
  // double press of Send cannot send anything twice.
  const payload = () => ({
    messageId: messageId ?? (messageIdRef.current = crypto.randomUUID()),
    audience: form.audience,
    classRoomId: form.audience === "CLASS" ? form.classRoomId : undefined,
    subject: form.subject || undefined,
    messageEn: form.messageEn,
    messageAr: form.messageAr,
    channels: form.channels,
    emergency: form.emergency,
  })

  const doPreview = async () => {
    setBusy(true)
    try {
      const data = await apiRequest<BroadcastPreview>("/api/v1/notify/broadcast/preview", {
        method: "POST",
        body: JSON.stringify(payload()),
      })
      setPreview(data)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const send = () => {
    confirm.confirm({
      title: nc.send,
      description: nc.sendConfirm,
      onConfirm: async () => {
        setBusy(true)
        try {
          const data = await apiRequest<BroadcastResult>("/api/v1/notify/broadcast", {
            method: "POST",
            body: JSON.stringify(payload()),
          })
          toast.success(nc.broadcastSent)
          toast(nc.recipientsCount.replace("{count}", String(data.total)))
          setPreview(null)
          setMessageId(null)
          messageIdRef.current = crypto.randomUUID()
        } catch (e) {
          toast.error((e as Error).message)
        } finally {
          setBusy(false)
        }
      },
    })
  }

  return (
    <div className="space-y-4" data-testid="notify-broadcast">
      <Card>
        <CardContent className="grid gap-4 px-4 py-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label>{nc.audience}</Label>
              <Select
                value={form.audience}
                onValueChange={(v) => setForm({ ...form, audience: v as Audience, classRoomId: "" })}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {AUDIENCES.map((a) => (
                    <SelectItem key={a} value={a}>
                      {a === "ALL_STAFF" ? nc.audienceAllStaff
                        : a === "ALL_PARENTS" ? nc.audienceAllParents
                        : a === "ALL_STUDENTS" ? nc.audienceAllStudents
                        : nc.audienceClass}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {form.audience === "CLASS" && (
              <div className="grid gap-1.5">
                <Label>{nc.class}</Label>
                <Select value={form.classRoomId} onValueChange={(v) => setForm({ ...form, classRoomId: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {classes.map((c) => (
                      <SelectItem key={c.id} value={c.id}>{refName(locale, c)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          <div className="grid gap-1.5">
            <Label>{nc.channels}</Label>
            <div className="flex flex-wrap gap-4">
              {FORM_CHANNELS.map((channel) => (
                <label key={channel} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={form.channels.includes(channel)}
                    onCheckedChange={(v) => toggleChannel(channel, v === true)}
                  />
                  {channelLabel(nc, channel)}
                </label>
              ))}
            </div>
          </div>

          <div className="grid gap-1.5">
            <Label>{nc.subject}</Label>
            <Input value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} />
          </div>
          <div className="grid gap-1.5">
            <Label>{nc.message}</Label>
            <Textarea rows={4} value={form.messageEn} onChange={(e) => setForm({ ...form, messageEn: e.target.value })} />
          </div>
          <div className="grid gap-1.5">
            <Label>{nc.messageAr}</Label>
            <Textarea rows={4} dir="rtl" value={form.messageAr} onChange={(e) => setForm({ ...form, messageAr: e.target.value })} />
          </div>

          <div className="flex items-center gap-3">
            <Switch checked={form.emergency} onCheckedChange={(v) => setForm({ ...form, emergency: v === true })} />
            <div className="flex items-center gap-2">
              <Label>{nc.emergency}</Label>
              {form.emergency && <Badge variant="destructive">{nc.emergency}</Badge>}
            </div>
          </div>
          <p className="text-muted-foreground text-xs">{nc.emergencyHint}</p>

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={doPreview} disabled={!canSend || !canSubmit || busy}>
              {nc.testRender}
            </Button>
            <Button onClick={send} disabled={!canSend || !canSubmit || busy}>
              {nc.send}
            </Button>
          </div>
        </CardContent>
      </Card>

      {preview && (
        <Card>
          <CardContent className="space-y-3 px-4 py-4">
            <p className="text-sm font-semibold">{nc.recipientsCount.replace("{count}", String(preview.total))}</p>
            <p className="flex flex-wrap gap-2 text-xs">
              {Object.entries(preview.perChannel).map(([channel, n]) => (
                <Badge key={channel} variant="secondary">
                  {channelLabel(nc, channel)}: <span dir="ltr">{n}</span>
                </Badge>
              ))}
            </p>
            <div className="space-y-2">
              {preview.sample.map((r, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2 rounded border bg-muted/30 px-3 py-2">
                  <span className="text-sm font-medium">{r.name}</span>
                  <span className="flex flex-wrap gap-1">
                    {FORM_CHANNELS.filter((c) => r.channelContacts[c]).map((c) => (
                      <Badge key={c} variant="outline">{channelLabel(nc, c)}</Badge>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
      {confirm.confirmDialog}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

function TemplatesTab({ canSend, confirm }: { canSend: boolean; confirm: ReturnType<typeof useConfirm> }) {
  const t = useT()
  const nc = t.notifyCenter
  const [items, setItems] = useState<TemplateItem[]>([])
  const [loading, setLoading] = useState(true)
  const [dialog, setDialog] = useState<{ mode: "create" | "edit"; tpl?: TemplateItem } | null>(null)
  const [form, setForm] = useState({ code: "", name: "", channel: "ANY", subjectEn: "", subjectAr: "", bodyEn: "", bodyAr: "", variables: "" })
  const [previewTpl, setPreviewTpl] = useState<TemplateItem | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await apiRequest<{ items: TemplateItem[] }>("/api/v1/notify/templates")
      setItems(data.items)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const openCreate = () => {
    setForm({ code: "", name: "", channel: "ANY", subjectEn: "", subjectAr: "", bodyEn: "", bodyAr: "", variables: "" })
    setDialog({ mode: "create" })
  }
  const openEdit = (tpl: TemplateItem) => {
    setForm({
      code: tpl.code,
      name: tpl.name,
      channel: tpl.channel,
      subjectEn: tpl.subjectEn ?? "",
      subjectAr: tpl.subjectAr ?? "",
      bodyEn: tpl.bodyEn,
      bodyAr: tpl.bodyAr,
      variables: tpl.variables.join(", "),
    })
    setDialog({ mode: "edit", tpl })
  }

  const save = async () => {
    if (!dialog) return
    const payload = {
      code: form.code,
      name: form.name,
      channel: form.channel,
      subjectEn: form.subjectEn || undefined,
      subjectAr: form.subjectAr || undefined,
      bodyEn: form.bodyEn,
      bodyAr: form.bodyAr,
      variables: form.variables.split(",").map((v) => v.trim()).filter(Boolean),
    }
    try {
      if (dialog.mode === "create") {
        await apiRequest("/api/v1/notify/templates", { method: "POST", body: JSON.stringify(payload) })
      } else if (dialog.tpl) {
        await apiRequest(`/api/v1/notify/templates/${dialog.tpl.id}`, { method: "PATCH", body: JSON.stringify(payload) })
      }
      toast.success(t.common.saved)
      setDialog(null)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const remove = (tpl: TemplateItem) => {
    confirm.confirm({
      title: t.common.delete,
      description: `${tpl.code} — ${tpl.name}`,
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/notify/templates/${tpl.id}`, { method: "DELETE" })
          toast.success(t.common.deleted)
          await load()
        } catch (e) {
          toast.error((e as Error).message)
        }
      },
    })
  }

  const previewVars = (tpl: TemplateItem) =>
    Object.fromEntries(tpl.variables.map((v) => [v, SAMPLE_VAR_VALUES[v] ?? `[${v}]`]))

  return (
    <div className="space-y-4" data-testid="notify-templates">
      {canSend && (
        <div className="flex justify-end">
          <Button onClick={openCreate}>+ {nc.newTemplate}</Button>
        </div>
      )}
      {loading ? (
        <p className="text-muted-foreground text-sm">…</p>
      ) : items.length === 0 ? (
        <p className="text-muted-foreground text-sm">{nc.noTemplates}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{nc.templateCode}</TableHead>
              <TableHead>{nc.templateName}</TableHead>
              <TableHead>{nc.templateChannel}</TableHead>
              <TableHead>{nc.variables}</TableHead>
              <TableHead className="text-right">{t.common.actions}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((tpl) => (
              <TableRow key={tpl.id}>
                <TableCell className="font-medium">
                  <span dir="ltr">{tpl.code}</span>
                  {tpl.isSystem && <Badge variant="outline" className="ms-2">system</Badge>}
                </TableCell>
                <TableCell>{tpl.name}</TableCell>
                <TableCell>
                  <Badge variant={tpl.channel === "ANY" ? "secondary" : "info"}>
                    {tpl.channel === "ANY" ? nc.anyChannel : channelLabel(nc, tpl.channel)}
                  </Badge>
                </TableCell>
                <TableCell className="max-w-64 truncate text-muted-foreground" dir="ltr">
                  {tpl.variables.length > 0 ? tpl.variables.join(", ") : "—"}
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-1">
                    <Button size="sm" variant="outline" onClick={() => setPreviewTpl(tpl)}>{nc.testRender}</Button>
                    {canSend && (
                      <>
                        <Button size="sm" variant="outline" onClick={() => openEdit(tpl)}>{t.common.edit}</Button>
                        {!tpl.isSystem && (
                          <Button size="sm" variant="destructive" onClick={() => remove(tpl)}>{t.common.delete}</Button>
                        )}
                      </>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <Dialog open={!!dialog} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{dialog?.mode === "create" ? nc.newTemplate : nc.editTemplate}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label>{nc.templateCode}</Label>
                <Input
                  dir="ltr"
                  value={form.code}
                  disabled={dialog?.mode === "edit" && !!dialog.tpl?.isSystem}
                  onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                />
              </div>
              <div className="grid gap-1.5">
                <Label>{nc.templateName}</Label>
                <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label>{nc.templateChannel}</Label>
              <Select value={form.channel} onValueChange={(v) => setForm({ ...form, channel: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TEMPLATE_CHANNELS.map((c) => (
                    <SelectItem key={c} value={c}>{c === "ANY" ? nc.anyChannel : channelLabel(nc, c)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label>{nc.subjectEn}</Label>
              <Input value={form.subjectEn} onChange={(e) => setForm({ ...form, subjectEn: e.target.value })} />
            </div>
            <div className="grid gap-1.5">
              <Label>{nc.subjectAr}</Label>
              <Input dir="rtl" value={form.subjectAr} onChange={(e) => setForm({ ...form, subjectAr: e.target.value })} />
            </div>
            <div className="grid gap-1.5">
              <Label>{nc.bodyEn}</Label>
              <Textarea rows={3} value={form.bodyEn} onChange={(e) => setForm({ ...form, bodyEn: e.target.value })} />
            </div>
            <div className="grid gap-1.5">
              <Label>{nc.bodyAr}</Label>
              <Textarea rows={3} dir="rtl" value={form.bodyAr} onChange={(e) => setForm({ ...form, bodyAr: e.target.value })} />
            </div>
            <div className="grid gap-1.5">
              <Label>{nc.variables}</Label>
              <Input dir="ltr" value={form.variables} onChange={(e) => setForm({ ...form, variables: e.target.value })} />
              <p className="text-muted-foreground text-xs">{nc.variablesHint}</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>{t.common.cancel}</Button>
            <Button onClick={save} disabled={!form.code || !form.name || form.bodyEn.trim().length < 3 || form.bodyAr.trim().length < 3}>
              {t.common.save}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!previewTpl} onOpenChange={(o) => !o && setPreviewTpl(null)}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{previewTpl?.code}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <p className="text-muted-foreground text-xs">{nc.sampleVars}</p>
            <div className="grid gap-1.5">
              <Label>{nc.bodyEn}</Label>
              <p className="rounded border bg-muted/30 px-3 py-2 text-sm" dir="ltr">
                {previewTpl ? renderTemplateText(previewTpl.bodyEn, previewVars(previewTpl)) : ""}
              </p>
            </div>
            <div className="grid gap-1.5">
              <Label>{nc.bodyAr}</Label>
              <p className="rounded border bg-muted/30 px-3 py-2 text-sm" dir="rtl">
                {previewTpl ? renderTemplateText(previewTpl.bodyAr, previewVars(previewTpl)) : ""}
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPreviewTpl(null)}>{t.common.cancel}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {confirm.confirmDialog}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Delivery history
// ---------------------------------------------------------------------------

function HistoryTab() {
  const confirm = useConfirm()
  const t = useT()
  const nc = t.notifyCenter
  const { locale } = useLocale()
  const [items, setItems] = useState<DeliveryItem[]>([])
  const [summary, setSummary] = useState<Record<string, number>>({})
  const [channelFilter, setChannelFilter] = useState("all")
  const [statusFilter, setStatusFilter] = useState("all")
  const [search, setSearch] = useState("")
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ pageSize: "50" })
      if (channelFilter !== "all") params.set("channel", channelFilter)
      if (statusFilter !== "all") params.set("status", statusFilter)
      if (search.trim()) params.set("search", search.trim())
      const data = await apiRequest<{ items: DeliveryItem[]; summary: Record<string, number> }>(
        `/api/v1/notify/history?${params.toString()}`
      )
      setItems(data.items)
      setSummary(data.summary)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [channelFilter, statusFilter, search])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <div className="space-y-4" data-testid="notify-history">
      <div className="flex flex-wrap items-center gap-2">
        {DELIVERY_STATUSES.map((s) => (
          <Badge key={s} variant={statusVariant(s)}>
            {statusLabel(nc, s)}: <span dir="ltr">{summary[s] ?? 0}</span>
          </Badge>
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <div className="grid gap-1.5">
          <Label>{nc.channels}</Label>
          <Select value={channelFilter} onValueChange={setChannelFilter}>
            <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t.common.all}</SelectItem>
              {["EMAIL", "SMS", "WHATSAPP", "PUSH"].map((c) => (
                <SelectItem key={c} value={c}>{channelLabel(nc, c)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label>{t.common.status}</Label>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t.common.all}</SelectItem>
              {DELIVERY_STATUSES.map((s) => (
                <SelectItem key={s} value={s}>{statusLabel(nc, s)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label>{t.common.search}</Label>
          <Input value={search} onChange={(e) => setSearch(e.target.value)} className="w-56" />
        </div>
      </div>

      {loading ? (
        <p className="text-muted-foreground text-sm">{t.common.loading}</p>
      ) : items.length === 0 ? (
        <p className="text-muted-foreground text-sm">{nc.noDeliveries}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t.common.date}</TableHead>
              <TableHead>{nc.channels}</TableHead>
              <TableHead>{nc.recipient}</TableHead>
              <TableHead>{nc.template}</TableHead>
              <TableHead>{nc.subject}</TableHead>
              <TableHead>{t.common.status}</TableHead>
              <TableHead>{nc.error}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((d) => (
              <TableRow key={d.id}>
                <TableCell className="whitespace-nowrap text-xs" dir="ltr">
                  {new Date(d.createdAt).toLocaleString(locale === "ar" ? "ar" : "en-GB")}
                </TableCell>
                <TableCell>
                  <Badge variant="info">{channelLabel(nc, d.channel)}</Badge>
                </TableCell>
                <TableCell className="max-w-48 truncate" dir="ltr">
                  {d.recipientMasked ?? d.userName ?? "—"}
                </TableCell>
                <TableCell className="text-xs" dir="ltr">{d.templateCode ?? "—"}</TableCell>
                <TableCell className="max-w-48 truncate">{d.subject ?? "—"}</TableCell>
                <TableCell>
                  <div className="flex items-center gap-1">
                    <Badge variant={statusVariant(d.status)}>{statusLabel(nc, d.status)}</Badge>
                    <span className="text-muted-foreground text-xs" dir="ltr">×{d.attempts}</span>
                  </div>
                  {(d.status === "CANCELLED" || d.status === "EXPIRED" || d.status === "UNKNOWN") && d.reason && (
                    <span className="text-muted-foreground block max-w-48 truncate text-xs" title={d.reason}>{d.reason}</span>
                  )}
                </TableCell>
                <TableCell className="max-w-48 truncate text-xs text-destructive" dir="ltr" title={d.error ?? undefined}>
                  {d.error ?? "—"}
                </TableCell>
                <TableCell>
                  {(d.status === "FAILED" || d.status === "UNKNOWN") && (
                    <Button
                      variant="outline"
                      size="sm"
                      data-testid="retry-delivery"
                      onClick={async () => {
                        const doRetry = async (confirmUnknown: boolean) => {
                          try {
                            await apiRequest("/api/v1/notify/retry", {
                              method: "POST",
                              body: JSON.stringify({ id: d.id, confirmUnknown }),
                            })
                            toast.success(nc.statusQueued)
                          } catch (e) {
                            toast.error((e as Error).message)
                          } finally {
                            load()
                          }
                        }
                        if (d.status === "UNKNOWN") {
                          // The family may have got it already — the screen
                          // says so before anything is sent again.
                          confirm.confirm({
                            title: nc.statusUnknown,
                            description: nc.unknownRetryWarning,
                            onConfirm: () => doRetry(true),
                          })
                        } else {
                          void doRetry(false)
                        }
                      }}
                    >
                      {nc.tryAgain}
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  )
}
