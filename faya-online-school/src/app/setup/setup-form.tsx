"use client"

import { useState } from "react"
import Link from "next/link"

import { apiRequest, ApiError } from "@/components/app/api-client"
import { useLocale, useT } from "@/components/app/locale-provider"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

const GRADES = Array.from({ length: 12 }, (_, i) => String(i + 1))
const EMPTY = { setupKey: "", schoolName: "", schoolNameAr: "", firstGrade: "1", lastGrade: "12", fullName: "", email: "", password: "", repeat: "" }

export function SetupForm() {
  const s = useT().setup
  const { locale } = useLocale()
  const [form, setForm] = useState(EMPTY)
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const set = (key: keyof typeof EMPTY) => (value: string) => setForm((f) => ({ ...f, [key]: value }))

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (form.password !== form.repeat) return setError(s.errRepeat)
    if (Number(form.firstGrade) > Number(form.lastGrade)) return setError(s.errGrades)
    setSaving(true)
    try {
      const { repeat: _repeat, ...body } = form
      await apiRequest("/api/v1/setup", {
        method: "POST",
        body: JSON.stringify({ ...body, firstGrade: Number(form.firstGrade), lastGrade: Number(form.lastGrade), locale }),
      })
      setDone(true)
    } catch (err) {
      const code = err instanceof ApiError ? err.code : ""
      setError(
        code === "WRONG_SETUP_KEY" ? s.errKey
        : code === "ALREADY_SET_UP" ? s.errDone
        : code === "VALIDATION_ERROR" ? s.errPassword
        : code === "RATE_LIMITED" ? s.errTooMany
        : s.errOther
      )
    } finally {
      setSaving(false)
    }
  }

  if (done) {
    return (
      <Card>
        <CardContent className="space-y-4 text-center">
          <p className="font-semibold">{s.doneTitle}</p>
          <p className="text-muted-foreground text-sm">{s.doneBody}</p>
          <Button asChild>
            <Link href="/login">{s.goLogin}</Link>
          </Button>
        </CardContent>
      </Card>
    )
  }

  const text = (key: "setupKey" | "schoolName" | "schoolNameAr" | "fullName" | "email" | "password" | "repeat", label: string, props: React.ComponentProps<typeof Input> = {}, hint?: string) => (
    <div className="space-y-2">
      <Label htmlFor={`setup-${key}`}>{label}</Label>
      <Input id={`setup-${key}`} required value={form[key]} onChange={(e) => set(key)(e.target.value)} {...props} />
      {hint && <p className="text-muted-foreground text-xs">{hint}</p>}
    </div>
  )
  const grade = (key: "firstGrade" | "lastGrade", label: string) => (
    <div className="space-y-2">
      <Label htmlFor={`setup-${key}`}>{label}</Label>
      <Select value={form[key]} onValueChange={set(key)}>
        <SelectTrigger id={`setup-${key}`} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {GRADES.map((g) => (
            <SelectItem key={g} value={g}>
              {g}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )

  return (
    <Card>
      <CardContent>
        <form onSubmit={submit} className="space-y-6" data-testid="setup-form">
          {text("setupKey", s.setupKey, { type: "password", dir: "ltr", autoComplete: "off" }, s.setupKeyHint)}
          <section className="space-y-4">
            <h2 className="font-semibold">{s.school}</h2>
            {text("schoolName", s.schoolName, { dir: "ltr", minLength: 2 })}
            {text("schoolNameAr", s.schoolNameAr, { dir: "rtl", minLength: 2 })}
            <div className="grid grid-cols-2 gap-4">
              {grade("firstGrade", s.firstGrade)}
              {grade("lastGrade", s.lastGrade)}
            </div>
          </section>
          <section className="space-y-4">
            <h2 className="font-semibold">{s.admin}</h2>
            {text("fullName", s.fullName, { autoComplete: "name", minLength: 2 })}
            {text("email", s.email, { type: "email", dir: "ltr", autoComplete: "email" })}
            {text("password", s.password, { type: "password", dir: "ltr", autoComplete: "new-password", minLength: 10, maxLength: 72 }, s.passwordHint)}
            {text("repeat", s.repeat, { type: "password", dir: "ltr", autoComplete: "new-password" })}
          </section>
          {error && (
            <div role="alert" className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm font-medium">
              {error}
            </div>
          )}
          <Button type="submit" className="w-full" disabled={saving}>
            {saving ? s.saving : s.submit}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
