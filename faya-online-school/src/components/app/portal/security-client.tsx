"use client"

// U1: the security page's own client — the own password, two-step sign-in
// (QR made on the server, the key as text, the first code switches it on, ten
// one-time recovery codes shown once), switching it off, and "sign out
// everywhere". Everything in Arabic and English.
import { useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useT } from "@/components/app/locale-provider"
import { ApiError } from "@/components/app/api-client"
import {
  buildChangePasswordBody,
  buildMfaConfirmBody,
  buildMfaDisableBody,
  buildRecoveryRegenerateBody,
} from "@/lib/auth-forms"

interface Props {
  mfaEnabled: boolean
  setupPending: boolean
  recoveryLeft: number
  mfaRequiredForMe: boolean
  requiredRoles: string[]
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  const json = await res.json()
  if (!res.ok || !json.ok) throw new ApiError(json?.error?.code ?? "ERROR", json?.error?.message ?? "Request failed", res.status)
  return json.data as T
}

export function SecurityClient({ mfaEnabled, setupPending, recoveryLeft, mfaRequiredForMe }: Props) {
  const t = useT()
  const sec = t.security

  // Own password.
  const [currentPassword, setCurrentPassword] = useState("")
  const [newPassword, setNewPassword] = useState("")

  // Two-step set-up.
  const [pending, setPending] = useState(false)
  const [setup, setSetup] = useState<{ qrDataUrl: string; key: string } | null>(null)
  const [code, setCode] = useState("")
  const [shownRecoveryCodes, setShownRecoveryCodes] = useState<string[] | null>(null)
  const [left, setLeft] = useState(recoveryLeft)

  // Switch off / new recovery codes.
  const [offPassword, setOffPassword] = useState("")
  const [offCode, setOffCode] = useState("")

  async function startSetup() {
    setPending(true)
    try {
      const data = await post<{ qrDataUrl: string; key: string; otpauthUrl: string }>("/api/v1/auth/mfa/setup", {})
      setSetup({ qrDataUrl: data.qrDataUrl, key: data.key })
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t.common.errorGeneric)
    } finally {
      setPending(false)
    }
  }

  async function confirmSetup() {
    setPending(true)
    try {
      const data = await post<{ recoveryCodes: string[] }>("/api/v1/auth/mfa/confirm", buildMfaConfirmBody({ code }))
      setSetup(null)
      setCode("")
      setShownRecoveryCodes(data.recoveryCodes)
      setLeft(10)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t.common.errorGeneric)
    } finally {
      setPending(false)
    }
  }

  async function changePassword() {
    setPending(true)
    try {
      await post("/api/v1/auth/password", buildChangePasswordBody({ currentPassword, newPassword }))
      toast.success(sec.passwordChanged)
      setCurrentPassword("")
      setNewPassword("")
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t.common.errorGeneric)
    } finally {
      setPending(false)
    }
  }

  async function switchOff() {
    setPending(true)
    try {
      await post("/api/v1/auth/mfa/disable", buildMfaDisableBody({ password: offPassword, code: offCode }))
      toast.success(sec.disabled)
      setOffPassword("")
      setOffCode("")
      setLeft(0)
      // The page re-renders from the server state.
      window.location.reload()
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t.common.errorGeneric)
    } finally {
      setPending(false)
    }
  }

  async function newRecoveryCodes() {
    setPending(true)
    try {
      const data = await post<{ recoveryCodes: string[] }>("/api/v1/auth/mfa/recovery", buildRecoveryRegenerateBody({ password: offPassword, code: offCode }))
      setShownRecoveryCodes(data.recoveryCodes)
      setLeft(10)
      setOffPassword("")
      setOffCode("")
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t.common.errorGeneric)
    } finally {
      setPending(false)
    }
  }

  async function signOutEverywhere() {
    setPending(true)
    try {
      await post("/api/v1/auth/sessions", {})
      toast.success(sec.signedOutEverywhere)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t.common.errorGeneric)
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="space-y-4" data-testid="security-client">
      {mfaRequiredForMe && !mfaEnabled && (
        <Card className="border-amber-500">
          <CardContent className="p-4 text-sm font-medium text-amber-700 dark:text-amber-400">{sec.setupBanner}</CardContent>
        </Card>
      )}

      {/* The own password */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{sec.changePassword}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="cur-pw">{sec.currentPassword}</Label>
            <Input id="cur-pw" type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} autoComplete="current-password" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="new-pw">{sec.newPassword}</Label>
            <Input id="new-pw" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" />
          </div>
          <Button disabled={pending || !currentPassword || !newPassword} onClick={changePassword}>
            {sec.changePassword}
          </Button>
        </CardContent>
      </Card>

      {/* Two-step sign-in */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{mfaEnabled ? sec.enabledTitle : sec.startSetup}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          {!mfaEnabled && !setup && !setupPending && (
            <>
              <Button disabled={pending} onClick={startSetup}>
                {sec.startSetup}
              </Button>
            </>
          )}
          {!mfaEnabled && setupPending && !setup && (
            <p className="text-muted-foreground text-sm">{sec.setupHint}</p>
          )}
          {setup && (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={setup.qrDataUrl} alt={sec.qrAlt} className="mx-auto size-56 rounded border bg-white p-1" />
              <div className="grid gap-1.5">
                <Label htmlFor="mfa-key">{sec.keyLabel}</Label>
                <Input id="mfa-key" readOnly value={setup.key} className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="mfa-code">{sec.codeLabel}</Label>
                <Input id="mfa-code" inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} maxLength={6} />
              </div>
              <Button disabled={pending || code.length !== 6} onClick={confirmSetup}>
                {sec.confirmSetup}
              </Button>
            </>
          )}
          {shownRecoveryCodes && (
            <div className="grid gap-2 rounded border bg-muted/40 p-3" data-testid="recovery-codes">
              <p className="text-xs font-medium">{sec.recoveryShowOnce}</p>
              <div className="grid grid-cols-2 gap-1 font-mono text-xs">
                {shownRecoveryCodes.map((c) => (
                  <span key={c}>{c}</span>
                ))}
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  void navigator.clipboard.writeText(shownRecoveryCodes.join("\n"))
                  toast.success(sec.copied)
                }}
              >
                {sec.copied}
              </Button>
            </div>
          )}
          {mfaEnabled && (
            <>
              <p className="text-muted-foreground text-sm">
                {left === 0 ? sec.codesLeftZero : `${sec.recoveryLeft}: ${left}`} · {sec.recoveryHint}
              </p>
              <div className="grid gap-1.5">
                <Label htmlFor="off-pw">{sec.passwordLabel}</Label>
                <Input id="off-pw" type="password" value={offPassword} onChange={(e) => setOffPassword(e.target.value)} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="off-code">{sec.codeLabel}</Label>
                <Input id="off-code" value={offCode} onChange={(e) => setOffCode(e.target.value)} />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" disabled={pending || !offPassword || !offCode} onClick={newRecoveryCodes}>
                  {sec.newRecovery}
                </Button>
                {mfaRequiredForMe ? (
                  <p className="text-destructive max-w-sm text-sm">{sec.requiredNoOff}</p>
                ) : (
                  <Button variant="destructive" disabled={pending || !offPassword || !offCode} onClick={switchOff}>
                    {sec.disableBtn}
                  </Button>
                )}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Sign out everywhere */}
      <Card>
        <CardContent className="p-4">
          <Button variant="outline" disabled={pending} onClick={signOutEverywhere}>
            {sec.signOutEverywhere}
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
