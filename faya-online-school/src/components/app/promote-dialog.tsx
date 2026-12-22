"use client"

import { useCallback, useEffect, useState } from "react"
import { GraduationCap, Wand2 } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useT, useLocale } from "@/components/app/locale-provider"
import { apiRequest, ApiError } from "@/components/app/api-client"
import { suggestMappings } from "@/lib/promotion"

interface YearOption {
  id: string
  name: string
  isActive: boolean
}
interface ClassLite {
  id: string
  name: string
  nameAr: string
  gradeLevelId: string
  gradeLevel: { id: string; level: number }
}
interface Mapping {
  fromClassId: string
  toClassId: string
}
interface Decision {
  studentId: string
  fullName: string
  fullNameAr: string | null
  fromClassId: string | null
  toClassId: string | null
  attendancePct: number | null
  decision: "PROMOTE" | "HELD_BACK" | "SKIPPED"
  reason: string | null
}

interface ClassesResponse {
  id: string
  name: string
  nameAr: string
  gradeLevelId: string
  gradeLevel: { id: string; level: number }
}

export function PromoteButton({ canPromote }: { canPromote: boolean }) {
  const t = useT()
  const p = t.promote
  const { locale } = useLocale()

  const [open, setOpen] = useState(false)
  const [years, setYears] = useState<YearOption[]>([])
  const [sourceYearId, setSourceYearId] = useState("")
  const [targetYearId, setTargetYearId] = useState("")
  const [threshold, setThreshold] = useState("75")
  const [sourceClasses, setSourceClasses] = useState<ClassLite[]>([])
  const [targetClasses, setTargetClasses] = useState<ClassLite[]>([])
  const [mappings, setMappings] = useState<Mapping[]>([])
  const [decisions, setDecisions] = useState<Decision[] | null>(null)
  const [counts, setCounts] = useState<{ promote: number; heldBack: number; skipped: number } | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [committing, setCommitting] = useState(false)

  useEffect(() => {
    if (!open || years.length > 0) return
    apiRequest<YearOption[]>("/api/v1/academic-years")
      .then((rows) => {
        setYears(rows)
        const active = rows.find((y) => y.isActive)
        if (active) setSourceYearId(active.id)
      })
      .catch((err) => toast.error(err instanceof Error ? err.message : t.common.errorGeneric))
  }, [open, years.length, t.common.errorGeneric])

  const loadClasses = useCallback(async (yearId: string, setFn: (c: ClassLite[]) => void) => {
    if (!yearId) {
      setFn([])
      return
    }
    try {
      const rows = await apiRequest<ClassesResponse[]>(`/api/v1/classes?yearId=${yearId}`)
      setFn(
        rows.map((c) => ({
          id: c.id,
          name: c.name,
          nameAr: c.nameAr,
          gradeLevelId: c.gradeLevelId,
          gradeLevel: c.gradeLevel,
        }))
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    }
  }, [t.common.errorGeneric])

  useEffect(() => {
    if (!open) return
    setDecisions(null)
    setCounts(null)
    loadClasses(sourceYearId, setSourceClasses)
  }, [open, sourceYearId, loadClasses])

  useEffect(() => {
    if (!open) return
    setDecisions(null)
    setCounts(null)
    loadClasses(targetYearId, setTargetClasses)
  }, [open, targetYearId, loadClasses])

  // Auto-suggest mappings when both class sets are loaded.
  useEffect(() => {
    if (sourceClasses.length === 0 || targetClasses.length === 0) {
      setMappings([])
      return
    }
    // Union of source-year and target-year grade levels (deduplicated by id) so
    // grades that exist only in the target year are still matched by level.
    const gradeLevels = [...new Map([...sourceClasses, ...targetClasses].map((c) => [c.gradeLevel.id, c.gradeLevel])).values()]
    setMappings(suggestMappings(sourceClasses, gradeLevels, targetClasses))
  }, [sourceClasses, targetClasses])

  function className(id: string | null | undefined, list: ClassLite[]): string {
    const c = list.find((x) => x.id === id)
    if (!c) return "—"
    return locale === "ar" ? c.nameAr : c.name
  }

  const reasonLabel = (r: string | null) => {
    if (!r) return ""
    if (r === "NO_TARGET_CLASS" || r === "NO_RETENTION_CLASS") return p.rNoTarget
    if (r === "NO_CLASS") return p.rNoClass
    if (r.startsWith("ATTENDANCE_BELOW")) return p.rAttendance
    if (r.startsWith("STATUS_")) return p.rStatus
    return r
  }

  const decisionBadge = (d: Decision) => {
    if (d.decision === "PROMOTE") return <Badge variant="success">{p.dPromote}</Badge>
    if (d.decision === "HELD_BACK") return <Badge variant="warning">{p.dHeldBack}</Badge>
    return <Badge variant="secondary">{p.dSkipped}</Badge>
  }

  async function preview() {
    setPreviewing(true)
    try {
      const res = await apiRequest<{ dryRun: boolean; decisions: Decision[]; counts: { promote: number; heldBack: number; skipped: number } }>(
        "/api/v1/students/promote",
        {
          method: "POST",
          body: JSON.stringify({
            sourceYearId,
            targetYearId,
            mappings,
            minAttendancePct: Number(threshold) || undefined,
            dryRun: true,
          }),
        }
      )
      setDecisions(res.decisions)
      setCounts(res.counts)
    } catch (err) {
      if (err instanceof ApiError) toast.error(err.message)
      else toast.error(t.common.errorGeneric)
    } finally {
      setPreviewing(false)
    }
  }

  async function commit() {
    setCommitting(true)
    try {
      const res = await apiRequest<{ promoted: number; counts: { promote: number; heldBack: number; skipped: number } }>(
        "/api/v1/students/promote",
        {
          method: "POST",
          body: JSON.stringify({
            sourceYearId,
            targetYearId,
            mappings,
            minAttendancePct: Number(threshold) || undefined,
            dryRun: false,
          }),
        }
      )
      toast.success(`${p.committed}: ${res.promoted}`)
      setOpen(false)
      setDecisions(null)
      setCounts(null)
    } catch (err) {
      if (err instanceof ApiError) toast.error(err.message)
      else toast.error(t.common.errorGeneric)
    } finally {
      setCommitting(false)
    }
  }

  if (!canPromote) return null

  const noTarget = targetYearId !== "" && targetClasses.length === 0

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <GraduationCap className="size-4" /> {p.title}
      </Button>

      <Dialog open={open} onOpenChange={(o) => !o && setOpen(false)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{p.title}</DialogTitle>
            <DialogDescription>{p.subtitle}</DialogDescription>
          </DialogHeader>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label>{p.sourceYear}</Label>
              <Select value={sourceYearId} onValueChange={setSourceYearId}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={t.common.select} />
                </SelectTrigger>
                <SelectContent>
                  {years.map((y) => (
                    <SelectItem key={y.id} value={y.id}>
                      {y.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>{p.targetYear}</Label>
              <Select value={targetYearId} onValueChange={setTargetYearId}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={t.common.select} />
                </SelectTrigger>
                <SelectContent>
                  {years
                    .filter((y) => y.id !== sourceYearId)
                    .map((y) => (
                      <SelectItem key={y.id} value={y.id}>
                        {y.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="threshold">{p.threshold}</Label>
              <Input id="threshold" type="number" dir="ltr" min={0} max={100} value={threshold} onChange={(e) => setThreshold(e.target.value)} />
            </div>
          </div>

          {noTarget && (
            <p className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-xs">{p.needTargetYear}</p>
          )}

          {/* Class mappings */}
          {sourceYearId && targetYearId && sourceClasses.length > 0 && (
            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5 text-xs">
                <Wand2 className="size-3.5" /> {p.colFrom} → {p.colTo}
              </Label>
              <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-lg border p-2">
                {sourceClasses.map((sc) => {
                  const mapping = mappings.find((m) => m.fromClassId === sc.id)
                  return (
                    <div key={sc.id} className="flex items-center gap-2 text-sm">
                      <span className="w-36 truncate">{className(sc.id, sourceClasses)}</span>
                      <span className="text-muted-foreground">→</span>
                      <Select
                        value={mapping?.toClassId ?? "none"}
                        onValueChange={(v) => {
                          setMappings((m) => {
                            const without = m.filter((x) => x.fromClassId !== sc.id)
                            return v === "none" ? without : [...without, { fromClassId: sc.id, toClassId: v }]
                          })
                        }}
                      >
                        <SelectTrigger className="h-8 flex-1">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">{t.common.none}</SelectItem>
                          {targetClasses.map((tc) => (
                            <SelectItem key={tc.id} value={tc.id}>
                              {className(tc.id, targetClasses)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* Preview decisions */}
          {decisions && counts && (
            <div className="space-y-2">
              <p className="text-muted-foreground text-xs">
                {p.summary}: {counts.promote} / {counts.heldBack} / {counts.skipped}
              </p>
              <div className="max-h-56 overflow-y-auto rounded-lg border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/60 sticky top-0">
                    <tr className="text-muted-foreground text-start text-xs">
                      <th className="p-2 text-start font-medium">{p.colStudent}</th>
                      <th className="p-2 text-start font-medium">{p.colFrom}</th>
                      <th className="p-2 text-start font-medium">{p.colTo}</th>
                      <th className="p-2 text-center font-medium">{p.colAttendance}</th>
                      <th className="p-2 text-start font-medium">{p.colDecision}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {decisions.map((d) => (
                      <tr key={d.studentId} className="border-t">
                        <td className="p-2">
                          {locale === "ar" && d.fullNameAr ? d.fullNameAr : d.fullName}
                          {d.reason && <div className="text-muted-foreground text-[10px]">{reasonLabel(d.reason)}</div>}
                        </td>
                        <td className="text-muted-foreground p-2 text-xs">{className(d.fromClassId, sourceClasses)}</td>
                        <td className="text-muted-foreground p-2 text-xs">{className(d.toClassId, targetClasses)}</td>
                        <td className="p-2 text-center text-xs">{d.attendancePct != null ? `${d.attendancePct}%` : "—"}</td>
                        <td className="p-2">{decisionBadge(d)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={preview} disabled={previewing || !sourceYearId || !targetYearId || mappings.length === 0}>
              {previewing ? t.common.loading : p.preview}
            </Button>
            <Button onClick={commit} disabled={committing || !decisions || decisions.length === 0}>
              {committing ? t.common.saving : p.commit}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
