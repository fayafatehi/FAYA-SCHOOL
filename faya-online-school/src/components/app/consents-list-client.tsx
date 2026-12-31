"use client"

import { useCallback, useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PageHeader } from "@/components/app/page-header"
import { useT, useLocale } from "@/components/app/locale-provider"

interface Row {
  studentId: string
  studentName: string
  className: string | null
  kinds: { kind: string; value: "YES" | "NO"; decided: "unanswered" | "answered" | "disagreed" }[]
}

const KIND_TITLES: Record<string, { en: string; ar: string }> = {
  PHOTOS_INTERNAL: { en: "Photos inside", ar: "الصور داخل المدرسة" },
  PHOTOS_PUBLIC: { en: "Photos public", ar: "الصور العامة" },
  LIVE_RECORDING: { en: "Class recording", ar: "تسجيل الحصص" },
}

/** K2: the school's list — who has not answered, by class, with the CSV
 *  export under the same rules as every other export. */
export function ConsentsListClient() {
  const t = useT()
  const c = t.consents
  const { locale } = useLocale()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [classRoomId, setClassRoomId] = useState<string>("all")
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([])
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const query = classRoomId === "all" ? "" : `?classRoomId=${classRoomId}`
      const res = await fetch(`/api/v1/consents/list${query}`)
      const json = await res.json()
      if (!json?.ok) throw new Error()
      setRows(json.data.classes as Row[])
      setError(null)
    } catch {
      setError(c.loadError)
    }
  }, [classRoomId, c.loadError])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    async function loadClasses() {
      try {
        const res = await fetch("/api/v1/classes")
        const json = await res.json()
        if (json?.ok && Array.isArray(json.data)) {
          setClasses((json.data as { id: string; name: string }[]).map((cl) => ({ id: cl.id, name: cl.name })))
        }
      } catch {
        // the class filter is optional
      }
    }
    void loadClasses()
  }, [])

  const shortKind = (key: string) => {
    const title = KIND_TITLES[key]
    return title ? title[locale] : key
  }

  return (
    <div>
      <PageHeader title={c.listTitle} subtitle={c.listSubtitle} />
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
          <CardTitle className="text-base">{c.listTitle}</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={classRoomId} onValueChange={setClassRoomId}>
              <SelectTrigger className="w-44" data-testid="consents-class-filter">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{c.allClasses}</SelectItem>
                {classes.map((cl) => (
                  <SelectItem key={cl.id} value={cl.id}>{cl.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button size="sm" variant="outline" onClick={() => window.open(`/api/v1/consents/export${classRoomId === "all" ? "" : `?classRoomId=${classRoomId}`}`, "_blank")} data-testid="consents-export">
              {c.exportCsv}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-1">
          {error && <p className="text-destructive text-sm">{error}</p>}
          {!rows && !error && <p className="text-muted-foreground text-sm">{t.common.loading}</p>}
          {rows?.length === 0 && <p className="text-muted-foreground text-sm">—</p>}
          {rows?.map((r) => (
            <div key={r.studentId} className="flex flex-wrap items-center justify-between gap-2 border-b py-2 text-sm last:border-0" data-testid="consents-row">
              <span className="min-w-0 font-medium">{r.studentName}</span>
              <span className="text-muted-foreground text-xs">{r.className}</span>
              <div className="flex flex-wrap gap-1.5">
                {r.kinds.map((k) => (
                  <Badge key={k.kind} variant={k.value === "YES" ? "success" : "secondary"} title={k.decided}>
                    {shortKind(k.kind)}: {k.value === "YES" ? c.yes : c.no}
                  </Badge>
                ))}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  )
}
