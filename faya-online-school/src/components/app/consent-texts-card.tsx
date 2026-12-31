"use client"

import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { useT, useLocale } from "@/components/app/locale-provider"

interface ConsentTextRow {
  key: string
  subject: string
  titleEn: string
  titleAr: string
  version: number
  textEn: string
  textAr: string
}

/**
 * K2: the consent texts on the Settings page. Changing a text creates a NEW
 * version (settings:manage): answers made for the old version count as not
 * answered and the family is asked again.
 */
export function ConsentTextsCard({ canManage }: { canManage: boolean }) {
  const t = useT()
  const c = t.consents
  const { locale } = useLocale()
  const [rows, setRows] = useState<ConsentTextRow[] | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [draftEn, setDraftEn] = useState("")
  const [draftAr, setDraftAr] = useState("")
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/consents/texts")
      const json = await res.json()
      if (!json?.ok) throw new Error()
      setRows(json.data.kinds as ConsentTextRow[])
    } catch {
      toast.error(c.loadError)
    }
  }, [c.loadError])

  useEffect(() => {
    void load()
  }, [load])

  const startEdit = (row: ConsentTextRow) => {
    setEditing(row.key)
    setDraftEn(row.textEn)
    setDraftAr(row.textAr)
  }

  const save = async (kind: string) => {
    setBusy(true)
    try {
      const res = await fetch("/api/v1/consents/texts", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, textEn: draftEn.trim(), textAr: draftAr.trim() }),
      })
      const json = await res.json()
      if (!json?.ok) throw new Error()
      toast.success(c.textSaved)
      setEditing(null)
      await load()
    } catch (e) {
      toast.error((e as Error).message || c.loadError)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card data-testid="consent-texts">
      <CardHeader>
        <CardTitle className="text-base">{c.textsTitle}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-muted-foreground text-sm">{c.textsHint}</p>
        {!rows && <p className="text-muted-foreground text-sm">{t.common.loading}</p>}
        {rows?.map((row) => (
          <div key={row.key} className="rounded-lg border px-3 py-2" data-testid={`consent-text-${row.key}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium">{locale === "ar" ? row.titleAr : row.titleEn}</span>
              <span className="text-muted-foreground text-xs" dir="ltr">v{row.version}</span>
            </div>
            {editing === row.key ? (
              <div className="mt-2 space-y-2">
                <div className="grid gap-1.5">
                  <Label dir="ltr">EN</Label>
                  <textarea value={draftEn} onChange={(e) => setDraftEn(e.target.value)} rows={3} maxLength={2000} className="border-input bg-background w-full rounded-md border px-3 py-2 text-sm" dir="ltr" />
                </div>
                <div className="grid gap-1.5">
                  <Label dir="rtl">AR</Label>
                  <textarea value={draftAr} onChange={(e) => setDraftAr(e.target.value)} rows={3} maxLength={2000} className="border-input bg-background w-full rounded-md border px-3 py-2 text-sm" dir="rtl" />
                </div>
                <div className="flex gap-1.5">
                  <Button size="sm" onClick={() => void save(row.key)} disabled={busy || draftEn.trim().length < 10 || draftAr.trim().length < 10} data-testid={`consent-text-save-${row.key}`}>
                    {c.saveText}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setEditing(null)}>
                    {c.cancel}
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <p className="text-muted-foreground mt-1 text-xs" dir="auto">{row.textEn}</p>
                <p className="text-muted-foreground text-xs" dir="auto">{row.textAr}</p>
                {canManage && (
                  <Button size="sm" variant="outline" className="mt-2" onClick={() => startEdit(row)} disabled={!canManage}>
                    {c.edit}
                  </Button>
                )}
              </>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  )
}
