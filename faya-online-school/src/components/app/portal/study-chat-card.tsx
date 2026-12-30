"use client"

import { useState } from "react"
import { useT } from "@/components/app/locale-provider"
import { PortalSection, PortalEmpty, usePortalResource, loadJson } from "@/components/app/portal/portal-shell"
import { Button } from "@/components/ui/button"
import { ApiError } from "@/components/app/api-client"
import { Send } from "lucide-react"
import type { CoachCard } from "@/lib/study-coach"

interface StudyCoachPayload {
  role: string
  generatedAt: string
  chatEnabled: boolean
  students: CoachCard[]
}

interface ChatTurn {
  role: "user" | "assistant"
  content: string
}

/**
 * FUT-04 batch 3: the conversational half of the study assistant, mounted in
 * the student portal only (parents keep the read-only coach card). Reads
 * chatEnabled from the study-coach payload; sends the whole conversation to
 * POST /api/v1/assistant/study-chat, which builds the guardrailed prompt and
 * answers through the configured provider. The server stores nothing.
 */
export function StudyChatCard() {
  const t = useT()
  const sc = t.studyChat

  const resource = usePortalResource<StudyCoachPayload>(() =>
    loadJson<StudyCoachPayload>("/api/v1/assistant/study-coach")
  )

  const [turns, setTurns] = useState<ChatTurn[]>([])
  const [input, setInput] = useState("")
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<"rateLimited" | "unavailable" | "error" | null>(null)

  if (resource.loading) return null
  if (resource.error || !resource.data) return null
  if (!resource.data.chatEnabled) {
    return (
      <PortalSection title={sc.title}>
        <PortalEmpty title={sc.unavailable} hint={sc.unavailableHint} />
      </PortalSection>
    )
  }

  async function send() {
    const content = input.trim()
    if (!content || sending) return
    setError(null)
    setSending(true)
    const history: ChatTurn[] = [...turns, { role: "user" as const, content }].slice(-18)
    try {
      const res = await loadJson<{ reply: string }>("/api/v1/assistant/study-chat", {
        method: "POST",
        body: JSON.stringify({ messages: history, lang: document.documentElement.lang === "ar" ? "ar" : "en" }),
      })
      setTurns([...history, { role: "assistant", content: res.reply }])
      setInput("")
    } catch (e) {
      const code = e instanceof ApiError ? e.code : "ERROR"
      setError(code === "RATE_LIMITED" ? "rateLimited" : code === "ASSISTANT_UNAVAILABLE" ? "unavailable" : "error")
    } finally {
      setSending(false)
    }
  }

  return (
    <PortalSection title={sc.title}>
      <div className="space-y-3" data-testid="study-chat-card">
        {turns.length === 0 && <p className="text-muted-foreground text-sm">{sc.greeting}</p>}
        {turns.map((turn, i) =>
          turn.role === "assistant" ? (
            <div
              key={i}
              data-testid="study-chat-reply"
              className="rounded-lg border bg-background px-3 py-2 text-sm whitespace-pre-wrap"
            >
              {turn.content}
            </div>
          ) : (
            <div key={i} className="bg-primary/10 text-primary-foreground ml-8 rounded-lg px-3 py-2 text-sm whitespace-pre-wrap">
              {turn.content}
            </div>
          )
        )}
        {sending && <p className="text-muted-foreground text-sm">{sc.thinking}</p>}
        {error && (
          <p className="text-destructive text-sm" data-testid="study-chat-error">
            {sc[error]}
          </p>
        )}
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void send()
          }}
        >
          <textarea
            data-testid="study-chat-input"
            className="border-input focus-visible:ring-ring max-h-32 min-h-9 flex-1 resize-y rounded-md border bg-transparent px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2"
            placeholder={sc.placeholder}
            value={input}
            rows={2}
            maxLength={1000}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                void send()
              }
            }}
          />
          <Button type="submit" size="sm" disabled={sending || input.trim().length === 0} data-testid="study-chat-send">
            <Send className="size-4" />
            {sc.send}
          </Button>
        </form>
        <p className="text-muted-foreground text-xs">{sc.disclaimer}</p>
      </div>
    </PortalSection>
  )
}
