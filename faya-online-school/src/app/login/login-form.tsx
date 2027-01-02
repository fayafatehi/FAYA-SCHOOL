"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { ShieldCheck, KeyRound, Fingerprint } from "lucide-react"
import { toast } from "sonner"
import { startAuthentication } from "@simplewebauthn/browser"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { BrandLogo } from "@/components/brand/logo"
import { LanguageSwitcher } from "@/components/app/language-switcher"
import { ThemeSwitcher } from "@/components/app/theme-switcher"
import { useT } from "@/components/app/locale-provider"
import type { DemoLogins } from "@/lib/demo"

export function LoginForm({ demo, notSetUp }: { demo: DemoLogins | null; notSetUp: boolean }) {
  const t = useT()
  const router = useRouter()
  const params = useSearchParams()
  const nextUrl = params.get("next") || "/admin"

  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [mfaRequired, setMfaRequired] = useState(false)
  const [mfaCode, setMfaCode] = useState("")
  // U1: "I don't have my phone" — the same body { code }, a recovery code
  // instead of the app's 6 digits.
  const [useRecovery, setUseRecovery] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [passkeySupported, setPasskeySupported] = useState(false)

  useEffect(() => {
    setPasskeySupported(typeof window !== "undefined" && typeof window.PublicKeyCredential !== "undefined")
  }, [])

  // FUT-03 batch 1: passkey sign-in — ceremony options, then the assertion.
  async function submitPasskey() {
    setPending(true)
    setError(null)
    try {
      const optRes = await fetch(`/api/v1/auth/passkey/login-options${email ? `?email=${encodeURIComponent(email)}` : ""}`)
      const optBody = await optRes.json()
      if (!optRes.ok || !optBody.ok) {
        setError(t.passkey.loginFailed)
        return
      }
      const assertion = await startAuthentication({ optionsJSON: optBody.data })
      const res = await fetch("/api/v1/auth/passkey/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(assertion),
      })
      const body = await res.json()
      if (!res.ok || !body.ok) {
        setError(body?.error?.code === "DISABLED" ? t.auth.errDisabled : t.passkey.loginFailed)
        return
      }
      router.push(nextUrl)
      router.refresh()
    } catch {
      setError(t.passkey.loginFailed)
    } finally {
      setPending(false)
    }
  }

  async function submitLogin(e?: React.FormEvent) {
    e?.preventDefault()
    setPending(true)
    setError(null)
    try {
      const res = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      })
      const body = await res.json()
      if (!res.ok || !body.ok) {
        const code: string = body?.error?.code ?? ""
        setError(
          code === "LOCKED" ? t.auth.errLocked
          : code === "DISABLED" ? t.auth.errDisabled
          : t.auth.errInvalid
        )
        return
      }
      if (body.data.mfaRequired) {
        setMfaRequired(true)
        return
      }
      router.push(nextUrl)
      router.refresh()
    } catch {
      setError(t.common.errorGeneric)
    } finally {
      setPending(false)
    }
  }

  async function submitMfa(e?: React.FormEvent) {
    e?.preventDefault()
    setPending(true)
    setError(null)
    try {
      const res = await fetch("/api/v1/auth/mfa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: mfaCode }),
      })
      const body = await res.json()
      if (!res.ok || !body.ok) {
        setError(t.auth.errMfa)
        return
      }
      router.push(nextUrl)
      router.refresh()
    } catch {
      setError(t.common.errorGeneric)
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="bg-background flex min-h-screen flex-col">
      <div className="flex justify-end gap-1 p-4">
        <LanguageSwitcher />
        <ThemeSwitcher />
      </div>

      <div className="flex flex-1 items-center justify-center px-4 pb-16">
        <div className="w-full max-w-sm">
          <div className="mb-8 text-center">
            <Link href="/" className="mb-6 inline-flex">
              <BrandLogo variant="bilingual" className="h-12" />
            </Link>
            <h1 className="font-display text-2xl font-bold tracking-tight">{t.common.appName}</h1>
            <p className="text-muted-foreground mt-1 text-sm">{t.auth.signInSub}</p>
          </div>

          <Card>
            <CardContent className="space-y-4">
              {!mfaRequired ? (
                <form onSubmit={submitLogin} className="space-y-4">
                  <div className="text-center">
                    <p className="text-sm font-medium">{t.auth.signIn}</p>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="email">{t.auth.emailLabel}</Label>
                    <Input
                      id="email"
                      type="email"
                      dir="ltr"
                      autoComplete="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@faya.school"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="password">{t.auth.passwordLabel}</Label>
                    <Input
                      id="password"
                      type="password"
                      dir="ltr"
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </div>
                  {error && (
                    <div className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-xs font-medium">{error}</div>
                  )}
                  <Button type="submit" className="w-full" disabled={pending} data-testid="password-login">
                    {pending ? t.auth.signingIn : t.auth.signInBtn}
                  </Button>
                  {passkeySupported && (
                    <>
                      <div className="flex items-center gap-3">
                        <span className="bg-border h-px flex-1" />
                        <span className="text-muted-foreground text-xs">{t.auth.or}</span>
                        <span className="bg-border h-px flex-1" />
                      </div>
                      <Button type="button" variant="outline" className="w-full" disabled={pending} onClick={submitPasskey} data-testid="passkey-login">
                        <Fingerprint className="size-4" />
                        {t.passkey.loginButton}
                      </Button>
                    </>
                  )}
                </form>
              ) : (
                <form onSubmit={submitMfa} className="space-y-4">
                  <div className="flex items-center gap-3 rounded-lg bg-primary/5 p-3">
                    <ShieldCheck className="text-primary size-5 shrink-0" />
                    <div>
                      <p className="text-sm font-semibold">{t.auth.mfaTitle}</p>
                      <p className="text-muted-foreground text-xs">{t.auth.mfaDesc}</p>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="mfa">{useRecovery ? t.auth.recoveryCodeLabel : t.auth.mfaCodeLabel}</Label>
                    <Input
                      id="mfa"
                      dir="ltr"
                      inputMode={useRecovery ? "text" : "numeric"}
                      maxLength={useRecovery ? 39 : 6}
                      required
                      className="text-center font-mono text-lg tracking-[0.4em]"
                      value={mfaCode}
                      onChange={(e) => setMfaCode(useRecovery ? e.target.value.toUpperCase() : e.target.value.replace(/\D/g, ""))}
                    />
                    <button type="button" className="text-muted-foreground hover:text-foreground text-xs underline" onClick={() => { setUseRecovery(!useRecovery); setMfaCode("") }}>
                      {useRecovery ? t.auth.useAppCode : t.auth.noPhone}
                    </button>
                  </div>
                  {error && (
                    <div className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-xs font-medium">{error}</div>
                  )}
                  <Button type="submit" className="w-full" disabled={pending}>
                    <KeyRound className="size-4" />
                    {pending ? t.auth.verifying : t.auth.verifyBtn}
                  </Button>
                </form>
              )}
            </CardContent>
          </Card>

          {notSetUp && (
            <p className="mt-4 text-center text-sm">
              <Link href="/setup" className="text-primary font-medium underline">
                {t.auth.firstSetup}
              </Link>
            </p>
          )}

          {demo && (
            <Card className="mt-4" data-testid="demo-logins">
              <CardContent className="space-y-2">
                <p className="text-muted-foreground text-xs font-medium">
                  {t.auth.demoTitle} — {t.auth.demoHint}: <code className="text-foreground font-mono font-semibold">{demo.password}</code>
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {demo.emails.map((acc) => (
                    <button
                      key={acc}
                      type="button"
                      onClick={() => {
                        setEmail(acc)
                        setPassword(demo.password)
                        setError(null)
                      }}
                      className="hover:bg-accent hover:text-accent-foreground rounded-md border px-2 py-1 text-xs transition-colors"
                      dir="ltr"
                    >
                      {acc.split("@")[0]}
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}
