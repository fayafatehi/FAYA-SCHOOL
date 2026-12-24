"use client"

import { useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { PortalSection, PortalEmpty } from "@/components/app/portal/portal-shell"
import { useT, useLocale } from "@/components/app/locale-provider"
import { startRegistration } from "@simplewebauthn/browser"
import { Fingerprint } from "lucide-react"

interface PasskeyRow {
  id: string
  deviceType: string
  backedUp: boolean
  transports: string[]
  createdAt: string
  lastUsedAt: string | null
}

/**
 * FUT-03 batch 1: passkey management for the signed-in user — register a new
 * passkey (browser ceremony), list registered ones, remove by row id.
 */
export function PasskeyManager() {
  const t = useT()
  const pk = t.passkey
  const { locale } = useLocale()

  const [rows, setRows] = useState<PasskeyRow[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function load() {
    try {
      const res = await fetch("/api/v1/auth/passkey")
      const body = await res.json()
      if (res.ok && body.ok) setRows(body.data.passkeys as PasskeyRow[])
    } catch {
      setRows([])
    }
  }

  useEffect(() => {
    load()
  }, [])

  async function register() {
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      const optRes = await fetch("/api/v1/auth/passkey/register-options")
      const optBody = await optRes.json()
      if (!optRes.ok || !optBody.ok) throw new Error("options failed")
      const attestation = await startRegistration({ optionsJSON: optBody.data })
      const res = await fetch("/api/v1/auth/passkey/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(attestation),
      })
      const body = await res.json()
      if (!res.ok || !body.ok) throw new Error(body?.error?.code ?? "register failed")
      setMessage(pk.added)
      await load()
    } catch {
      setError(pk.registerFailed)
    } finally {
      setBusy(false)
    }
  }

  async function remove(id: string) {
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      const res = await fetch(`/api/v1/auth/passkey/${id}`, { method: "DELETE" })
      const body = await res.json()
      if (!res.ok || !body.ok) throw new Error("remove failed")
      setMessage(pk.deleted)
      await load()
    } catch {
      setError(pk.registerFailed)
    } finally {
      setBusy(false)
    }
  }

  function fmt(iso: string | null): string {
    return iso ? new Date(iso).toLocaleDateString(locale === "ar" ? "ar" : "en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—"
  }

  const supported = typeof window !== "undefined" && typeof window.PublicKeyCredential !== "undefined"

  return (
    <PortalSection title={pk.title}>
      <Card>
        <CardContent className="space-y-3">
          <p className="text-muted-foreground text-sm">{pk.description}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={register} disabled={busy || !supported} data-testid="passkey-register">
              <Fingerprint className="size-4" />
              {pk.register}
            </Button>
            {!supported && <span className="text-destructive text-xs">{pk.notSupported}</span>}
          </div>
          {message && <p className="text-emerald-700 text-xs dark:text-emerald-400">{message}</p>}
          {error && <p className="text-destructive text-xs">{error}</p>}

          {rows && rows.length === 0 && <PortalEmpty title={pk.empty} hint={pk.emptyHint} />}
          {rows && rows.length > 0 && (
            <div className="space-y-2" data-testid="passkey-list">
              {rows.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-b pb-2 last:border-0 last:pb-0">
                  <div className="min-w-0 text-sm">
                    <div className="font-medium">
                      {r.deviceType === "multiDevice" ? pk.synced : pk.thisDevice}
                      {r.backedUp && <span className="text-muted-foreground font-normal"> · {pk.backedUp}</span>}
                    </div>
                    <div className="text-muted-foreground text-xs">
                      {pk.registeredOn}: {fmt(r.createdAt)} · {pk.lastUsed}: {fmt(r.lastUsedAt)}
                    </div>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => remove(r.id)} disabled={busy} data-testid="passkey-remove">
                    {pk.remove}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </PortalSection>
  )
}
