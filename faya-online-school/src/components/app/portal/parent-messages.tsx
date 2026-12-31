"use client"

import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Inbox, MailOpen, MessageSquarePlus, Reply, Send, SendHorizontal } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { apiRequest } from "@/components/app/api-client"
import { MessageReviewNotice, MessageReportButton } from "@/components/app/portal/message-safety-bar"
import { loadJson, PortalEmpty, PortalError, PortalLoading, PortalSection, usePortalResource } from "@/components/app/portal/portal-shell"
import { useLocale, useT } from "@/components/app/locale-provider"
import { cn, formatDateTime } from "@/lib/utils"
import {
  listOf,
  useKeyedResource,
  type ContactItem,
  type MessageItem,
} from "@/components/app/portal/parent-shared"

type Box = "inbox" | "sent"

function senderOf(m: MessageItem): { id: string | null; name: string } {
  const id = m.senderId ?? m.sender?.id ?? null
  const name = m.senderName ?? m.sender?.name ?? m.sender?.fullName ?? m.senderId ?? "—"
  return { id, name }
}

function recipientOf(m: MessageItem): { id: string | null; name: string } {
  const id = m.recipientId ?? m.recipient?.id ?? null
  const name = m.recipientName ?? m.recipient?.name ?? m.recipient?.fullName ?? m.recipientId ?? "—"
  return { id, name }
}

/**
 * Messages tab: inbox/sent with unread badges, teacher-only recipients,
 * compose / reply / mark-as-read. Same UX as the student portal but the
 * contact picker is filtered to role === "TEACHER".
 */
export function ParentMessages() {
  const t = useT()
  const { locale } = useLocale()

  const [box, setBox] = useState<Box>("inbox")
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [composeOpen, setComposeOpen] = useState(false)
  const [composePrefill, setComposePrefill] = useState<{ recipientId?: string; subject?: string }>({})
  const [markingRead, setMarkingRead] = useState(false)

  const messages = useKeyedResource<MessageItem[]>(box, async () =>
    listOf<MessageItem>(await loadJson(`/api/v1/messages?box=${box}`))
  )

  const contacts = usePortalResource<ContactItem[]>(async () => {
    const data = await loadJson<{ items?: ContactItem[] } | ContactItem[]>("/api/v1/messages/contacts")
    return (Array.isArray(data) ? data : (data?.items ?? [])).filter((c) => c?.role === "TEACHER")
  })

  const messageItems = messages.data ?? []
  const teacherContacts = contacts.data ?? []

  // Reset selection when the box changes.
  useEffect(() => {
    setSelectedId(null)
  }, [box])

  const unreadCount = messageItems.filter((m) => !m.readAt).length
  const selected = messageItems.find((m) => m.id === selectedId) ?? null

  function openCompose(prefill: { recipientId?: string; subject?: string }) {
    setComposePrefill(prefill)
    setComposeOpen(true)
  }

  async function markRead(id: string) {
    setMarkingRead(true)
    try {
      await apiRequest(`/api/v1/messages/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "read" }),
      })
      messages.refetch()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setMarkingRead(false)
    }
  }

  function replyTo(m: MessageItem) {
    const from = senderOf(m)
    const isTeacher = teacherContacts.some((c) => c.id === from.id)
    if (!isTeacher) {
      toast.error(t.messages.notAllowed)
      return
    }
    openCompose({ recipientId: from.id ?? undefined, subject: m.subject ? `Re: ${m.subject}` : undefined })
  }

  return (
    <div className="space-y-4" data-testid="parent-messages">
      <PortalSection
        title={t.messages.title}
        action={
          <Button size="sm" onClick={() => openCompose({})}>
            <MessageSquarePlus className="size-3.5" /> {t.messages.compose}
          </Button>
        }
      >
        {/* inbox / sent switcher */}
        <div role="tablist" className="mb-3 flex gap-2">
          <button
            role="tab"
            aria-selected={box === "inbox"}
            onClick={() => setBox("inbox")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors",
              box === "inbox" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:bg-accent hover:text-foreground"
            )}
          >
            <Inbox className="size-3.5" />
            {t.messages.inbox}
            {unreadCount > 0 && (
              <span className="bg-destructive text-destructive-foreground inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-bold text-white" dir="ltr">
                {unreadCount}
              </span>
            )}
          </button>
          <button
            role="tab"
            aria-selected={box === "sent"}
            onClick={() => setBox("sent")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors",
              box === "sent" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:bg-accent hover:text-foreground"
            )}
          >
            <Send className="size-3.5" />
            {t.messages.sent}
          </button>
        </div>

        {/* selected message detail */}
        {selected && selected.id && (
          <div className="bg-muted/40 mb-3 rounded-lg border p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-medium">{selected.subject || "—"}</div>
                <div className="text-muted-foreground mt-0.5 text-xs">
                  {box === "inbox" ? `${t.messages.from}: ${senderOf(selected).name}` : `${t.messages.to}: ${recipientOf(selected).name}`}
                  {selected.createdAt && (
                    <>
                      {" · "}
                      <span dir="ltr">{formatDateTime(selected.createdAt, locale)}</span>
                    </>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap gap-1.5">
                {box === "inbox" && !selected.readAt && (
                  <Button size="sm" variant="outline" disabled={markingRead} onClick={() => markRead(selected.id!)}>
                    <MailOpen className="size-3.5" /> {t.messages.markRead}
                  </Button>
                )}
                {box === "inbox" && (
                  <Button size="sm" variant="outline" onClick={() => replyTo(selected)}>
                    <Reply className="size-3.5" /> {t.messages.reply}
                  </Button>
                )}
                {box === "inbox" && selected.id && <MessageReportButton messageId={selected.id} />}
                <Button size="sm" variant="ghost" onClick={() => setSelectedId(null)}>
                  {t.common.close}
                </Button>
              </div>
            </div>
            <div className="mt-2 text-sm whitespace-pre-wrap">{selected.body || "—"}</div>
          </div>
        )}

        {messages.loading ? (
          <PortalLoading rows={3} />
        ) : messages.error ? (
          <PortalError message={messages.error} onRetry={messages.refetch} />
        ) : messageItems.length === 0 ? (
          <PortalEmpty title={t.messages.noMessages} />
        ) : (
          <div className="space-y-2">
            {messageItems.map((m, i) => {
              const party = box === "inbox" ? senderOf(m) : recipientOf(m)
              const unread = box === "inbox" && !m.readAt
              return (
                <button
                  key={m.id ?? i}
                  onClick={() => setSelectedId(m.id ?? null)}
                  className={cn(
                    "flex w-full items-start justify-between gap-2 rounded-lg border p-3 text-start transition-colors hover:bg-accent/50",
                    unread && "border-primary/40 bg-primary/5"
                  )}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={cn("truncate font-medium", unread && "font-semibold")}>{m.subject || "—"}</span>
                      {unread && <Badge variant="info">{t.messages.unread}</Badge>}
                    </div>
                    <div className="text-muted-foreground mt-0.5 text-xs">
                      {box === "inbox" ? `${t.messages.from}: ${party.name}` : `${t.messages.to}: ${party.name}`}
                      {m.createdAt && (
                        <>
                          {" · "}
                          <span dir="ltr">{formatDateTime(m.createdAt, locale)}</span>
                        </>
                      )}
                    </div>
                  </div>
                  {unread && <span className="bg-destructive mt-1.5 size-2 shrink-0 rounded-full" aria-hidden />}
                </button>
              )
            })}
          </div>
        )}

        <p className="text-muted-foreground/70 mt-2 text-xs">{t.messages.conversationLimit}</p>
      </PortalSection>

      {composeOpen && <MessageReviewNotice />}
      <ComposeDialog
        open={composeOpen}
        onOpenChange={setComposeOpen}
        contacts={teacherContacts}
        contactsLoading={contacts.loading}
        prefill={composePrefill}
        onSent={() => messages.refetch()}
      />
    </div>
  )
}

function ComposeDialog({
  open,
  onOpenChange,
  contacts,
  contactsLoading,
  prefill,
  onSent,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  contacts: ContactItem[]
  contactsLoading: boolean
  prefill: { recipientId?: string; subject?: string }
  onSent?: () => void
}) {
  const t = useT()
  const [recipientId, setRecipientId] = useState("")
  const [subject, setSubject] = useState("")
  const [body, setBody] = useState("")
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (open) {
      setRecipientId(prefill.recipientId ?? "")
      setSubject(prefill.subject ?? "")
      setBody("")
      setSaving(false)
    }
  }, [open, prefill])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    // Mirror the API contract: recipientId + subject (min 1) + body are required.
    if (!recipientId || !subject.trim() || !body.trim()) return
    setSaving(true)
    try {
      await apiRequest("/api/v1/messages", {
        method: "POST",
        body: JSON.stringify({
          recipientId,
          subject: subject.trim(),
          body: body.trim(),
        }),
      })
      toast.success(t.messages.sentSuccess)
      onOpenChange(false)
      onSent?.()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t.messages.compose}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="msg-recipient">{t.messages.recipient}</Label>
            <Select value={recipientId} onValueChange={setRecipientId}>
              <SelectTrigger id="msg-recipient" className="w-full">
                <SelectValue placeholder={contactsLoading ? t.common.loading : t.messages.chooseRecipient} />
              </SelectTrigger>
              <SelectContent>
                {contacts.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name ?? c.id}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="msg-subject">{t.messages.subjectLabel}</Label>
            <Input
              id="msg-subject"
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              maxLength={150}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="msg-body">{t.messages.body}</Label>
            <Textarea id="msg-body" rows={5} required value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t.common.cancel}
            </Button>
            <Button
              type="submit"
              disabled={saving || !recipientId || !subject.trim() || !body.trim()}
            >
              <SendHorizontal className="size-3.5" />
              {saving ? t.common.saving : t.messages.send}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
