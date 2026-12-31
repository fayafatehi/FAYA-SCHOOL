"use client"

import { useEffect, useState, type FormEvent } from "react"
import { Inbox, Mail, PenLine, Send } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { PortalEmpty, PortalError, PortalLoading, PortalSection, loadJson, usePortalResource } from "@/components/app/portal/portal-shell"
import { useLocale, useT } from "@/components/app/locale-provider"
import { ApiError } from "@/components/app/api-client"
import { MessageReviewNotice, MessageReportButton } from "@/components/app/portal/message-safety-bar"
import {
  DateText,
  asItems,
  personName,
  type ContactItem,
  type MessageItem,
} from "@/components/app/portal/student-shared"

type Box = "inbox" | "sent"

const NOT_ALLOWED_CODES = new Set(["FORBIDDEN", "NOT_ALLOWED", "MESSAGE_NOT_ALLOWED"])
const EMPTY: MessageItem[] = []

export function StudentMessages() {
  const t = useT()
  const m = t.messages

  const [box, setBox] = useState<Box>("inbox")
  const [unread, setUnread] = useState(0)
  const [compose, setCompose] = useState<{ recipientId?: string; subject?: string } | null>(null)
  const [refreshTick, setRefreshTick] = useState(0)

  return (
    <div className="space-y-4" data-testid="student-messages">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant={box === "inbox" ? "default" : "outline"}
          onClick={() => setBox("inbox")}
        >
          <Inbox className="size-4" /> {m.inbox}
          {box === "inbox" && unread > 0 && (
            <span className="bg-destructive ms-1 inline-flex min-w-5 items-center justify-center rounded-full px-1 text-xs font-bold text-white">
              {unread}
            </span>
          )}
        </Button>
        <Button size="sm" variant={box === "sent" ? "default" : "outline"} onClick={() => setBox("sent")}>
          <Send className="size-4" /> {m.sent}
        </Button>
        <Button size="sm" className="ms-auto" onClick={() => setCompose({})}>
          <PenLine className="size-4" /> {m.compose}
        </Button>
      </div>

      <MessageBox
        key={`${box}:${refreshTick}`}
        box={box}
        onUnread={box === "inbox" ? setUnread : undefined}
        onReply={(msg) =>
          setCompose({
            recipientId: box === "inbox" ? msg.sender?.id : msg.recipient?.id,
            subject: `Re: ${msg.subject}`,
          })
        }
      />

      {compose && (
        <MessageReviewNotice />
      )}
      {compose && (
        <ComposeDialog
          initial={compose}
          onClose={() => setCompose(null)}
          onSent={() => {
            setCompose(null)
            setRefreshTick((n) => n + 1)
          }}
        />
      )}
    </div>
  )
}

function MessageBox({
  box,
  onUnread,
  onReply,
}: {
  box: Box
  onUnread?: (n: number) => void
  onReply: (msg: MessageItem) => void
}) {
  const t = useT()
  const m = t.messages
  const { locale } = useLocale()

  const messages = usePortalResource(async () =>
    asItems<MessageItem>(await loadJson(`/api/v1/messages?box=${box}`))
  )
  const items = messages.data ?? EMPTY
  const [selectedId, setSelectedId] = useState<string | null>(null)

  useEffect(() => {
    if (!onUnread) return
    onUnread(items.filter((x) => !x.readAt).length)
  }, [items, onUnread])

  async function markRead(id: string) {
    try {
      await loadJson(`/api/v1/messages/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "read" }),
      })
      messages.refetch()
    } catch {
      toast.error(t.common.errorGeneric)
    }
  }

  function openMessage(msg: MessageItem) {
    setSelectedId(msg.id)
    if (box === "inbox" && !msg.readAt) void markRead(msg.id)
  }

  const selected = items.find((x) => x.id === selectedId) ?? null

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <PortalSection title={box === "inbox" ? m.inbox : m.sent}>
        {messages.loading ? (
          <PortalLoading rows={4} />
        ) : messages.error ? (
          <PortalError message={messages.error} onRetry={messages.refetch} />
        ) : items.length === 0 ? (
          <PortalEmpty title={m.noMessages} hint={m.conversationLimit} />
        ) : (
          <ul className="space-y-2">
            {items.map((msg) => {
              const counterpart = box === "inbox" ? msg.sender : msg.recipient
              return (
                <li key={msg.id}>
                  <button
                    type="button"
                    onClick={() => openMessage(msg)}
                    className={`hover:bg-accent flex w-full flex-col gap-0.5 rounded-lg border px-3 py-2 text-start transition-colors ${
                      selectedId === msg.id ? "border-primary bg-accent/50" : ""
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium">
                        {box === "inbox" ? `${m.from}: ${personName(counterpart)}` : `${m.to}: ${personName(counterpart)}`}
                      </span>
                      {!msg.readAt && <span className="bg-destructive size-2 shrink-0 rounded-full" aria-label={m.unread} />}
                    </span>
                    <span className="truncate text-xs">{msg.subject}</span>
                    <span className="text-muted-foreground text-xs">
                      <DateText date={msg.createdAt} time locale={locale} />
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </PortalSection>

      <PortalSection title={m.title}>
        {!selected ? (
          <PortalEmpty title={m.noMessages} hint={m.chooseRecipient} />
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h4 className="text-sm font-semibold">{selected.subject}</h4>
                <p className="text-muted-foreground mt-0.5 text-xs">
                  {box === "inbox" ? `${m.from}: ${personName(selected.sender)}` : `${m.to}: ${personName(selected.recipient)}`}
                </p>
              </div>
              {box === "inbox" && !selected.readAt && <Badge variant="warning">{m.unread}</Badge>}
            </div>
            <p className="min-h-[80px] rounded-md border px-3 py-2 text-sm whitespace-pre-line">{selected.body}</p>
            <div className="text-muted-foreground text-xs">
              <DateText date={selected.createdAt} time locale={locale} />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => onReply(selected)}>
                <Mail className="size-4" /> {m.reply}
              </Button>
              {box === "inbox" && !selected.readAt && (
                <Button size="sm" variant="outline" onClick={() => void markRead(selected.id)}>
                  {m.markRead}
                </Button>
              )}
              {box === "inbox" && <MessageReportButton messageId={selected.id} />}
            </div>
          </div>
        )}
      </PortalSection>
    </div>
  )
}

function ComposeDialog({
  initial,
  onClose,
  onSent,
}: {
  initial: { recipientId?: string; subject?: string }
  onClose: () => void
  onSent: () => void
}) {
  const t = useT()
  const m = t.messages

  const contacts = usePortalResource(async () => asItems<ContactItem>(await loadJson("/api/v1/messages/contacts")))
  const contactItems = contacts.data ?? []

  const [recipientId, setRecipientId] = useState(initial.recipientId ?? "")
  const [subject, setSubject] = useState(initial.subject ?? "")
  const [body, setBody] = useState("")
  const [sending, setSending] = useState(false)

  async function send(e: FormEvent) {
    e.preventDefault()
    if (!recipientId || !subject.trim() || !body.trim()) return
    setSending(true)
    try {
      await loadJson("/api/v1/messages", {
        method: "POST",
        body: JSON.stringify({ recipientId, subject: subject.trim(), body: body.trim() }),
      })
      toast.success(m.sentSuccess)
      onSent()
    } catch (err) {
      if (err instanceof ApiError && NOT_ALLOWED_CODES.has(err.code)) toast.error(m.notAllowed)
      else toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSending(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{m.compose}</DialogTitle>
          <DialogDescription>{m.conversationLimit}</DialogDescription>
        </DialogHeader>
        <form onSubmit={send} className="grid gap-3">
          <div className="space-y-1.5">
            <Label>{m.recipient}</Label>
            {contacts.loading ? (
              <PortalLoading rows={1} />
            ) : contacts.error ? (
              <PortalError message={contacts.error} onRetry={contacts.refetch} />
            ) : contactItems.length === 0 ? (
              <PortalEmpty title={m.chooseRecipient} hint={m.conversationLimit} />
            ) : (
              <Select value={recipientId} onValueChange={setRecipientId}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={m.chooseRecipient} />
                </SelectTrigger>
                <SelectContent>
                  {contactItems.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                      {c.role ? ` · ${c.role}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="msg-subject">{m.subjectLabel}</Label>
            <Input id="msg-subject" value={subject} onChange={(e) => setSubject(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="msg-body">{m.body}</Label>
            <Textarea id="msg-body" rows={5} value={body} onChange={(e) => setBody(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t.common.cancel}
            </Button>
            <Button type="submit" disabled={sending || !recipientId || !subject.trim() || !body.trim()}>
              <Send className="size-4" /> {sending ? t.common.saving : m.send}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
