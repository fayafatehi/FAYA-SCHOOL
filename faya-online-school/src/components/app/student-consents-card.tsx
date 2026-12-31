"use client"

import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useT, useLocale } from "@/components/app/locale-provider"

interface StudentConsents {
  studentId: string
  studentName: string
  kinds: { key: string; value: "YES" | "NO"; decided: "unanswered" | "answered" | "disagreed" }[]
  guardians: { guardianId: string; guardianUserId: string | null; name: string }[]
}

const CHILD_KINDS = ["PHOTOS_INTERNAL", "PHOTOS_PUBLIC", "LIVE_RECORDING"]

const KIND_KEYS = ["PHOTOS_INTERNAL", "PHOTOS_PUBLIC", "LIVE_RECORDING"]

/**
 * K2: the consent state on the student page, for everyone who may read base
 * student data (the page checks before it reads). Staff holding
 * guardians:manage may also record an answer the guardian gave on paper —
 * the row records the paper channel and who entered it.
 */
export function ConsentsCard({ studentId, canPaper }: { studentId: string; canPaper: boolean }) {
  const t = useT()
  const c = t.consents
  const { locale } = useLocale()
  const [data, setData] = useState<StudentConsents | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [paperKind, setPaperKind] = useState<string>("")
  const [paperValue, setPaperValue] = useState<string>("")
  const [paperGuardian, setPaperGuardian] = useState<string>("")
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/v1/consents/${studentId}`)
      const json = await res.json()
      if (!json?.ok) throw new Error()
      setData(json.data as StudentConsents)
      setError(null)
    } catch {
      setError(c.loadError)
    }
  }, [studentId, c.loadError])

  useEffect(() => {
    void load()
  }, [load])

  const savePaper = async () => {
    if (!paperKind || !paperValue || !paperGuardian) return
    setBusy(true)
    try {
      const res = await fetch("/api/v1/consents/paper", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: paperKind, value: paperValue, studentId, guardianId: paperGuardian }),
      })
      const json = await res.json()
      if (!json?.ok) throw new Error(json?.error?.message)
      toast.success(c.paperSaved)
      setPaperKind("")
      setPaperValue("")
      setPaperGuardian("")
      await load()
    } catch (e) {
      toast.error((e as Error).message || c.loadError)
    } finally {
      setBusy(false)
    }
  }

  const kindTitle = (key: string) => {
    const titles: Record<string, { en: string; ar: string }> = {
      PHOTOS_INTERNAL: { en: "Photos and videos used inside the school", ar: "الصور ومقاطع الفيديو داخل المدرسة" },
      PHOTOS_PUBLIC: { en: "Photos and videos in public", ar: "الصور ومقاطع الفيديو في المواد العامة" },
      LIVE_RECORDING: { en: "Recording of live classes", ar: "تسجيل الحصص المباشرة" },
    }
    const title = titles[key]
    return title ? title[locale] : key
  }

  return (
    <Card data-testid="student-consents">
      <CardHeader>
        <CardTitle className="text-base">{c.studentPageTitle}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {error && <p className="text-destructive text-sm">{error}</p>}
        {!data && !error && <p className="text-muted-foreground text-sm">{t.common.loading}</p>}
        {data?.kinds.map((k) => (
          <div key={k.key} className="flex flex-wrap items-center justify-between gap-2 border-b pb-2 text-sm last:border-0 last:pb-0">
            <span>{kindTitle(k.key)}</span>
            <Badge variant={k.value === "YES" ? "success" : "secondary"}>
              {k.value === "YES" ? c.familyYes : c.familyNo}
            </Badge>
          </div>
        ))}
        {canPaper && data && (
          <div className="space-y-2 border-t pt-3" data-testid="consent-paper">
            <p className="text-sm font-medium">{c.paperEntry}</p>
            <p className="text-muted-foreground text-xs">{c.paperHint}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Select value={paperKind} onValueChange={setPaperKind}>
                <SelectTrigger className="w-56" data-testid="consent-paper-kind">
                  <SelectValue placeholder={c.studentPageTitle} />
                </SelectTrigger>
                <SelectContent>
                  {KIND_KEYS.map((k) => (
                    <SelectItem key={k} value={k}>{kindTitle(k)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={paperValue} onValueChange={setPaperValue}>
                <SelectTrigger className="w-28" data-testid="consent-paper-value">
                  <SelectValue placeholder={c.yes} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="YES">{c.yes}</SelectItem>
                  <SelectItem value="NO">{c.no}</SelectItem>
                </SelectContent>
              </Select>
              <Button size="sm" onClick={() => void savePaper()} disabled={busy || !paperKind || !paperValue || !paperGuardian} data-testid="consent-paper-save">
                {c.save}
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
