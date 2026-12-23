"use client"

// Standalone web-push opt-in button (P8-04). Renders nothing until the
// browser state is known, and silently stays hidden when push is unsupported
// (no VAPID key, missing Notification/SW APIs). Once subscribed it becomes an
// enabled bell that toggles the current browser's subscription off.
import { useEffect, useState } from "react"
import { Bell, BellRing } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { useT } from "@/components/app/locale-provider"
import { urlBase64ToUint8Array } from "@/lib/push-util"

type PushStatus = {
  vapidPublicKey: string | null
  subscribed: boolean
}

export function PushSubscribeButton() {
  const t = useT()
  const [phase, setPhase] = useState<"loading" | "hidden" | "idle" | "subscribed">("loading")
  const [busy, setBusy] = useState(false)
  const [vapidKey, setVapidKey] = useState<string | null>(null)
  const [endpoint, setEndpoint] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    async function init() {
      if (
        typeof window === "undefined" ||
        !("Notification" in window) ||
        !("serviceWorker" in navigator) ||
        !("PushManager" in window)
      ) {
        return // unsupported: render nothing, silently
      }
      let status: PushStatus
      try {
        status = await fetch("/api/v1/push").then(async (res) => {
          const json = (await res.json()) as { ok?: boolean; data?: PushStatus }
          if (!res.ok || !json.ok || !json.data) throw new Error("push status unavailable")
          return json.data
        })
      } catch {
        return // not signed in or API error: render nothing
      }
      if (!alive) return
      if (!status.vapidPublicKey) return // push disabled server-side
      setVapidKey(status.vapidPublicKey)

      const reg = await navigator.serviceWorker.getRegistration()
      const existing = reg ? await reg.pushManager.getSubscription() : null
      if (!alive) return
      setEndpoint(existing?.endpoint ?? null)
      if (Notification.permission === "granted" && (existing || status.subscribed)) {
        setPhase("subscribed")
      } else {
        setPhase("idle")
      }
    }
    init()
    return () => {
      alive = false
    }
  }, [])

  async function unsubscribe() {
    const reg = await navigator.serviceWorker.getRegistration()
    const sub = reg ? await reg.pushManager.getSubscription() : null
    const target = sub?.endpoint ?? endpoint
    if (sub) await sub.unsubscribe().catch(() => undefined)
    if (target) {
      await fetch("/api/v1/push", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: target }),
      })
    }
    setEndpoint(null)
    setPhase("idle")
    toast.success(t.push.unsubscribed)
  }

  async function subscribe() {
    if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
      toast.error(t.push.unsupported)
      return
    }
    if (!vapidKey) {
      toast.error(t.push.unsupported)
      return
    }
    let permission = Notification.permission
    if (permission === "denied") {
      toast.error(t.push.denied)
      return
    }
    if (permission !== "granted") {
      permission = await Notification.requestPermission()
    }
    if (permission !== "granted") {
      toast.error(t.push.denied)
      return
    }

    await navigator.serviceWorker.register("/sw.js")
    const ready = await navigator.serviceWorker.ready
    const sub = await ready.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidKey),
    })
    const json = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } }
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
      throw new Error("Incomplete push subscription")
    }
    await fetch("/api/v1/push", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys, userAgent: navigator.userAgent }),
    })
    setEndpoint(json.endpoint)
    setPhase("subscribed")
    toast.success(t.push.subscribed)
  }

  async function onClick() {
    if (busy || phase === "loading" || phase === "hidden") return
    setBusy(true)
    try {
      if (phase === "subscribed") await unsubscribe()
      else await subscribe()
    } catch (e) {
      const err = e as { name?: string }
      if (err.name === "NotAllowedError") toast.error(t.push.denied)
      else toast.error(t.push.unsupported)
      setPhase((p) => (p === "subscribed" ? "subscribed" : "idle"))
    } finally {
      setBusy(false)
    }
  }

  if (phase === "loading" || phase === "hidden") return null

  if (phase === "subscribed") {
    return (
      <Button
        variant="outline"
        size="sm"
        onClick={onClick}
        disabled={busy}
        title={t.push.enabled}
        aria-label={t.push.enabled}
      >
        <Bell className="h-4 w-4 text-teal-700" aria-hidden />
        <span className="hidden sm:inline">{t.push.enabled}</span>
      </Button>
    )
  }

  return (
    <Button variant="outline" size="sm" onClick={onClick} disabled={busy} aria-label={t.push.enable}>
      <BellRing className="h-4 w-4 text-teal-700" aria-hidden />
      <span className="hidden sm:inline">{t.push.enable}</span>
    </Button>
  )
}
