"use client"

import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import { BellRing, BookOpen, CalendarClock, CalendarDays, GraduationCap, Mail, MessageCircle, Smartphone, Wallet } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PageHeader } from "@/components/app/page-header"
import { useT } from "@/components/app/locale-provider"
import { useConfirm } from "@/components/app/confirm"
import { apiRequest } from "@/components/app/api-client"

type ChannelKey = "EMAIL" | "SMS" | "WHATSAPP" | "PUSH"

type ChannelCfg = {
  provider: string
  from?: string
  senderId?: string
  url?: string
  apiKey?: string
}

type ChannelsData = {
  channels: Record<ChannelKey, ChannelCfg>
  contacts: Record<ChannelKey, { staff: number; guardians: number } | null>
  // U3: for each real provider — the channel it serves, whether its
  // environment variables are set, and WHICH are missing (set/missing only).
  providers: Record<string, { channel: string; ready: boolean; missing: string[] }>
}

type WhatsAppTemplateEntry = {
  kind: string
  en: { text: string; approvedName: string | null }
  ar: { text: string; approvedName: string | null }
}

type SampleRow = { name: string; contact: string | null; studentName: string | null }

type RunCounts = { sent: number; simulated: number; failed: number; skipped: number; inApp: number }

type RunResult = {
  kind: string
  targets: number
  uniqueStudents: number
  withContact: number
  withoutContact: number
  counts?: RunCounts
  sample: SampleRow[]
}

const EDITABLE_CHANNELS: Array<Exclude<ChannelKey, "PUSH">> = ["EMAIL", "SMS", "WHATSAPP"]
const REMINDER_KINDS = ["FEES", "FEES_OVERDUE", "EXAMS", "HOMEWORK", "EVENTS"] as const
type ReminderKind = (typeof REMINDER_KINDS)[number]

/** Phase 8 admin: channel adapters (console/HTTP) and automated parent reminders. */
export function IntegrationsClient({ canManage, canSend }: { canManage: boolean; canSend: boolean }) {
  const t = useT()
  const ig = t.integrations
  const confirm = useConfirm()

  const [channels, setChannels] = useState<Record<ChannelKey, ChannelCfg> | null>(null)
  const [providers, setProviders] = useState<ChannelsData["providers"] | null>(null)
  const [templates, setTemplates] = useState<WhatsAppTemplateEntry[] | null>(null)
  const [tplName, setTplName] = useState<Record<string, string>>({})
  const [testChannel, setTestChannel] = useState<ChannelKey | null>(null)
  const [testRecipient, setTestRecipient] = useState("")
  const [testing, setTesting] = useState(false)

  const load = useCallback(async () => {
    try {
      const data = await apiRequest<ChannelsData>("/api/v1/integrations/channels")
      setChannels(data.channels)
      setProviders(data.providers)
    } catch (e) {
      toast.error((e as Error).message)
    }
    try {
      const tpls = await apiRequest<{ templates: WhatsAppTemplateEntry[] }>("/api/v1/settings/whatsapp-templates")
      setTemplates(tpls.templates)
      setTplName(Object.fromEntries(tpls.templates.flatMap((x) => [[`${x.kind}:en`, x.en.approvedName ?? ""], [`${x.kind}:ar`, x.ar.approvedName ?? ""]])))
    } catch {
      setTemplates(null)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const saveChannel = async (key: ChannelKey, cfg: ChannelCfg) => {
    if (!channels) return
    // PUT carries the whole config built from local state; masked/empty
    // apiKey values keep the stored secret server-side.
    const payload: Record<ChannelKey, ChannelCfg> = {
      EMAIL: channels.EMAIL,
      SMS: channels.SMS,
      WHATSAPP: channels.WHATSAPP,
      PUSH: { provider: channels.PUSH.provider },
    }
    payload[key] = cfg
    try {
      const data = await apiRequest<{ channels: Record<ChannelKey, ChannelCfg> }>("/api/v1/integrations/channels", {
        method: "PUT",
        body: JSON.stringify(payload),
      })
      setChannels(data.channels)
      toast.success(t.common.saved)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const sendTest = async () => {
    if (!testChannel) return
    setTesting(true)
    try {
      const outcome = await apiRequest<{ status: string; error?: string }>("/api/v1/integrations/test-send", {
        method: "POST",
        body: JSON.stringify({ channel: testChannel, recipient: testRecipient }),
      })
      if (outcome.status === "FAILED") {
        toast.error(ig.testFailed, { description: outcome.error ?? undefined })
      } else {
        // SIMULATED (console provider) counts as a success for this endpoint.
        toast.success(ig.testSent, { description: outcome.status })
      }
      setTestChannel(null)
      setTestRecipient("")
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="space-y-6" data-testid="integrations-admin">
      <PageHeader title={ig.title} subtitle={ig.description} />
      <Tabs defaultValue="channels">
        <TabsList className="flex-wrap">
          <TabsTrigger value="channels"><BellRing className="size-4" /> {ig.title}</TabsTrigger>
          {canSend && (
            <TabsTrigger value="reminders"><CalendarClock className="size-4" /> {ig.tabReminders}</TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="channels">
          <ChannelsTab
            channels={channels}
            providers={providers}
            templates={templates}
            tplName={tplName}
            setTplName={setTplName}
            canManage={canManage}
            onSave={saveChannel}
            onTest={setTestChannel}
          />
        </TabsContent>

        {canSend && (
          <TabsContent value="reminders">
            <RemindersTab confirm={confirm} />
          </TabsContent>
        )}
      </Tabs>

      <Dialog open={!!testChannel} onOpenChange={(o) => !o && setTestChannel(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{ig.testSend}{testChannel ? ` — ${testChannel}` : ""}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>{testChannel}</Label>
              <Input dir="ltr" value={testRecipient} onChange={(e) => setTestRecipient(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTestChannel(null)}>{t.common.cancel}</Button>
            <Button onClick={sendTest} disabled={testing || testRecipient.trim().length < 3}>{ig.testSend}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {confirm.confirmDialog}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Channels tab
// ---------------------------------------------------------------------------

function ChannelsTab({
  channels,
  providers,
  templates,
  tplName,
  setTplName,
  canManage,
  onSave,
  onTest,
}: {
  channels: Record<ChannelKey, ChannelCfg> | null
  providers: ChannelsData["providers"] | null
  templates: WhatsAppTemplateEntry[] | null
  tplName: Record<string, string>
  setTplName: (v: Record<string, string>) => void
  canManage: boolean
  onSave: (key: ChannelKey, cfg: ChannelCfg) => Promise<void>
  onTest: (channel: ChannelKey) => void
}) {
  const t = useT()
  const ig = t.integrations

  if (!channels) return <p className="text-muted-foreground text-sm">{t.common.loading}</p>

  const saveTemplates = async () => {
    try {
      const names = Object.entries(tplName)
        .filter(([, v]) => v.trim() !== "")
        .map(([key, v]) => {
          const [kind, lang] = key.split(":")
          return { kind, lang, name: v.trim() }
        })
      await apiRequest("/api/v1/settings/whatsapp-templates", { method: "PUT", body: JSON.stringify({ names }) })
      toast.success(t.common.saved)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="space-y-4" data-testid="integrations-channels">
      <p className="text-muted-foreground text-sm">{ig.channelsHint}</p>
      <p className="text-muted-foreground text-xs">{ig.maskedHint}</p>
      {providers && (
        <div className="space-y-1" data-testid="provider-status">
          {Object.entries(providers).map(([name, p]) => (
            <p key={name} className="text-xs">
              <span className="font-medium">{name}</span> ({p.channel}):{" "}
              {p.ready ? (
                <span className="text-green-600">{ig.varsSet}</span>
              ) : (
                <span className="text-destructive">{ig.varsMissing.replace("{vars}", p.missing.join(", "))}</span>
              )}
            </p>
          ))}
        </div>
      )}
      <div className="grid gap-3 lg:grid-cols-2">
        {EDITABLE_CHANNELS.map((key) => (
          <ChannelCard key={key} channelKey={key} cfg={channels[key]} canManage={canManage} onSave={onSave} onTest={onTest} />
        ))}
        <Card>
          <CardContent className="flex items-center justify-between px-4 py-4">
            <div className="flex items-center gap-2">
              <Smartphone className="text-muted-foreground size-4" />
              <h4 className="text-sm font-semibold">PUSH</h4>
            </div>
            <Badge variant="secondary">{ig.providerConsole}</Badge>
          </CardContent>
        </Card>
      </div>
      {templates && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{ig.whatsappTemplates}</CardTitle>
            <p className="text-muted-foreground text-xs">{ig.whatsappTemplatesHint}</p>
          </CardHeader>
          <CardContent className="space-y-3">
            {templates.map((tpl) => (
              <div key={tpl.kind} className="space-y-2 rounded border p-3" data-testid={`wa-template-${tpl.kind}`}>
                <p className="font-mono text-xs" dir="ltr">{tpl.en.text}</p>
                <p className="font-mono text-xs" dir="rtl">{tpl.ar.text}</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input dir="ltr" placeholder={ig.approvedNameEn} value={tplName[`${tpl.kind}:en`] ?? ""} disabled={!canManage} onChange={(e) => setTplName({ ...tplName, [`${tpl.kind}:en`]: e.target.value })} />
                  <Input dir="rtl" placeholder={ig.approvedNameAr} value={tplName[`${tpl.kind}:ar`] ?? ""} disabled={!canManage} onChange={(e) => setTplName({ ...tplName, [`${tpl.kind}:ar`]: e.target.value })} />
                </div>
              </div>
            ))}
            {canManage && (
              <Button size="sm" onClick={saveTemplates}>{ig.saveTemplateNames}</Button>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}

function ChannelCard({
  channelKey,
  cfg,
  canManage,
  onSave,
  onTest,
}: {
  channelKey: "EMAIL" | "SMS" | "WHATSAPP"
  cfg: ChannelCfg
  canManage: boolean
  onSave: (key: ChannelKey, cfg: ChannelCfg) => Promise<void>
  onTest: (channel: ChannelKey) => void
}) {
  const t = useT()
  const ig = t.integrations
  const [form, setForm] = useState<ChannelCfg>({ ...cfg })

  useEffect(() => {
    setForm({ ...cfg })
  }, [cfg])

  const isEmail = channelKey === "EMAIL"
  const Icon = isEmail ? Mail : MessageCircle

  return (
    <Card>
      <CardContent className="space-y-3 px-4 py-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Icon className="text-muted-foreground size-4" />
            <h4 className="text-sm font-semibold">{channelKey}</h4>
          </div>
          <Badge variant={form.provider === "http" ? "success" : "secondary"}>
            {form.provider === "http" ? ig.providerHttp : ig.providerConsole}
          </Badge>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label>{ig.provider}</Label>
            <Select value={form.provider} onValueChange={(v) => setForm({ ...form, provider: v })} disabled={!canManage}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="console">{ig.providerConsole}</SelectItem>
                <SelectItem value="http">{ig.providerHttp}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label>{isEmail ? ig.configFrom : ig.configSenderId}</Label>
            <Input
              dir="ltr"
              value={isEmail ? form.from ?? "" : form.senderId ?? ""}
              onChange={(e) => (isEmail ? setForm({ ...form, from: e.target.value }) : setForm({ ...form, senderId: e.target.value }))}
              disabled={!canManage}
            />
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label>{ig.configUrl}</Label>
            <Input dir="ltr" value={form.url ?? ""} onChange={(e) => setForm({ ...form, url: e.target.value })} disabled={!canManage} />
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label>{ig.configApiKey}</Label>
            <Input
              dir="ltr"
              type="password"
              value={form.apiKey ?? ""}
              onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
              disabled={!canManage}
            />
          </div>
        </div>
        {canManage && (
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="outline" onClick={() => onTest(channelKey)}>{ig.testSend}</Button>
            <Button size="sm" onClick={() => onSave(channelKey, form)}>{t.common.save}</Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Reminders tab
// ---------------------------------------------------------------------------

function RemindersTab({ confirm }: { confirm: ReturnType<typeof useConfirm> }) {
  return (
    <div className="grid gap-3 lg:grid-cols-2" data-testid="integrations-reminders">
      {REMINDER_KINDS.map((kind) => (
        <ReminderCard key={kind} kind={kind} confirm={confirm} />
      ))}
    </div>
  )
}

function kindLabel(
  kind: ReminderKind,
  ig: { reminderFees: string; reminderOverdue: string; reminderExams: string; reminderHomework: string; reminderEvents: string }
): string {
  if (kind === "FEES") return ig.reminderFees
  if (kind === "FEES_OVERDUE") return ig.reminderOverdue
  if (kind === "EXAMS") return ig.reminderExams
  if (kind === "HOMEWORK") return ig.reminderHomework
  return ig.reminderEvents
}

function ReminderCard({ kind, confirm }: { kind: ReminderKind; confirm: ReturnType<typeof useConfirm> }) {
  const t = useT()
  const ig = t.integrations
  const [daysAhead, setDaysAhead] = useState(7)
  const [preview, setPreview] = useState<RunResult | null>(null)
  const [busy, setBusy] = useState(false)

  const KindIcon = kind === "FEES" ? Wallet : kind === "EXAMS" ? GraduationCap : kind === "HOMEWORK" ? BookOpen : CalendarDays

  const run = async (dryRun: boolean) => {
    setBusy(true)
    try {
      const data = await apiRequest<RunResult>("/api/v1/reminders", {
        method: "POST",
        body: JSON.stringify({ kind, daysAhead, dryRun }),
      })
      setPreview(data)
      if (!dryRun && data.counts) {
        const delivered = data.counts.sent + data.counts.simulated
        toast.success(ig.runSent, { description: `${delivered} / ${data.targets}` })
      }
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const sendNow = () => {
    confirm.confirm({
      title: ig.sendNow,
      description: preview ? ig.targetsFound.replace("{count}", String(preview.targets)) : undefined,
      onConfirm: () => run(false),
    })
  }

  return (
    <Card>
      <CardContent className="space-y-3 px-4 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KindIcon className="text-muted-foreground size-4" />
            <h4 className="text-sm font-semibold">{kindLabel(kind, ig)}</h4>
          </div>
          <div className="flex items-center gap-2">
            <Label className="text-muted-foreground text-xs">{ig.daysAhead}</Label>
            <Input
              type="number"
              min={0}
              max={60}
              dir="ltr"
              className="w-20"
              value={daysAhead}
              onChange={(e) => setDaysAhead(Math.max(0, Math.min(60, Number(e.target.value) || 0)))}
            />
          </div>
        </div>

        {preview && (
          <div className="space-y-2">
            <p className="text-sm font-medium">
              {preview.targets === 0 ? ig.noTargets : ig.targetsFound.replace("{count}", String(preview.targets))}
            </p>
            {preview.withoutContact > 0 && (
              <p className="text-destructive text-xs" dir="ltr">
                {preview.withoutContact} / {preview.targets}
              </p>
            )}
            {preview.counts && (
              <p className="flex flex-wrap gap-1.5 text-xs">
                <Badge variant="success">SENT <span dir="ltr">{preview.counts.sent}</span></Badge>
                <Badge variant="secondary">SIMULATED <span dir="ltr">{preview.counts.simulated}</span></Badge>
                <Badge variant="destructive">FAILED <span dir="ltr">{preview.counts.failed}</span></Badge>
                <Badge variant="outline">SKIPPED <span dir="ltr">{preview.counts.skipped}</span></Badge>
              </p>
            )}
            {preview.sample.length > 0 && (
              <div className="space-y-1 rounded-md border bg-muted/30 p-2">
                <p className="text-muted-foreground text-xs">{ig.sampleRecipients}</p>
                {preview.sample.map((s, i) => (
                  <p key={i} className="text-xs">
                    {s.name}
                    {s.studentName ? <span className="text-muted-foreground"> · {ig.parentOf} {s.studentName}</span> : null}
                    {s.contact ? <span className="text-muted-foreground" dir="ltr"> · {s.contact}</span> : null}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <Button size="sm" variant="outline" onClick={() => run(true)} disabled={busy}>{ig.dryRun}</Button>
          <Button size="sm" onClick={sendNow} disabled={busy}>{ig.sendNow}</Button>
        </div>
      </CardContent>
    </Card>
  )
}
