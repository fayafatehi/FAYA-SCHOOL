"use client"

import { useState } from "react"
import Link from "next/link"

import { apiRequest, ApiError } from "@/components/app/api-client"
import { useLocale, useT } from "@/components/app/locale-provider"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { interpolate } from "@/lib/utils"
import type { InvitationKind } from "@/lib/invitations"

export function InviteForm({ token, kind, name, email: known, myEmail }: { token: string; kind: InvitationKind; name: string; email: string; myEmail: string | null }) {
  const t = useT().invitations
  const { locale } = useLocale()
  const [email, setEmail] = useState(known)
  const [password, setPassword] = useState("")
  const [repeat, setRepeat] = useState("")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<{ waiting: boolean } | null>(null)

  async function send(body: object) {
    setError(null)
    setSaving(true)
    try {
      setDone(await apiRequest<{ waiting: boolean }>("/api/v1/invitations/accept", { method: "POST", body: JSON.stringify({ token, ...body }) }))
    } catch (err) {
      const code = err instanceof ApiError ? err.code : ""
      setError(
        code === "EMAIL_IN_USE" ? t.errEmail
        : code === "VALIDATION_ERROR" ? t.errPassword
        : code === "LINK_NOT_VALID" ? t.invalidBody
        : code === "LOGIN_TAKEN" ? t.errTaken
        : code === "RATE_LIMITED" ? t.errTooMany
        : t.errOther
      )
    } finally {
      setSaving(false)
    }
  }

  if (done) {
    return (
      <Card>
        <CardContent className="space-y-4 text-center text-sm" data-testid="invite-done">
          <p className="font-semibold">{t.doneTitle}</p>
          <p className="text-muted-foreground">{done.waiting ? t.doneWaiting : t.doneReady}</p>
          <Button asChild>
            <Link href="/login">{t.goLogin}</Link>
          </Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardContent className="space-y-6">
        <div className="space-y-1 text-center text-sm">
          <p className="font-semibold">{interpolate(t.hello, { name })}</p>
          <p className="text-muted-foreground">{kind === "GUARDIAN" ? t.introGuardian : t.intro}</p>
        </div>
        {myEmail && (
          <Button type="button" variant="outline" className="h-auto w-full whitespace-normal" disabled={saving} onClick={() => send({ useMyLogin: true })}>
            {interpolate(t.useMine, { email: myEmail })}
          </Button>
        )}
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (password !== repeat) return setError(t.errRepeat)
            void send({ email, password, locale })
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="invite-email">{t.email}</Label>
            <Input id="invite-email" type="email" dir="ltr" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="invite-password">{t.password}</Label>
            <Input id="invite-password" type="password" dir="ltr" autoComplete="new-password" required minLength={10} maxLength={72} value={password} onChange={(e) => setPassword(e.target.value)} />
            <p className="text-muted-foreground text-xs">{t.passwordHint}</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="invite-repeat">{t.repeat}</Label>
            <Input id="invite-repeat" type="password" dir="ltr" autoComplete="new-password" required value={repeat} onChange={(e) => setRepeat(e.target.value)} />
          </div>
          {error && (
            <div role="alert" className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm font-medium">
              {error}
            </div>
          )}
          <Button type="submit" className="w-full" disabled={saving}>
            {saving ? t.saving : t.create}
          </Button>
        </form>
        {!myEmail && kind !== "STUDENT" && (
          <p className="text-muted-foreground text-center text-sm">
            <Link href={`/login?next=${encodeURIComponent(`/invite/${token}`)}`} className="text-primary underline">
              {t.haveLogin}
            </Link>
          </p>
        )}
      </CardContent>
    </Card>
  )
}
