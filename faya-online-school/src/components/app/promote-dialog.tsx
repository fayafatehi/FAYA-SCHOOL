"use client"

import { useCallback, useEffect, useRef, useState } from "react"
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
import { parseAttendanceThreshold, suggestMappings } from "@/lib/promotion"
import { useConfirm } from "@/components/app/confirm"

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
  decision: "PROMOTE" | "HELD_BACK" | "SKIPPED" | "MANUAL_REVIEW"
  reason: string | null
}

interface Counts {
  promote: number
  heldBack: number
  skipped: number
  manualReview: number
}

type Review = "PROMOTE" | "HELD_BACK"

interface ClassesResponse {
  id: string
  name: string
  nameAr: string
  gradeLevelId: string
  gradeLevel: { id: string; level: number }
}

export function PromoteButton({ canPromote, canManageClasses = false }: { canPromote: boolean; /** T2: classes:manage — may promote over capacity after the screen asks. */ canManageClasses?: boolean }) {
  const t = useT()
  const p = t.promote
  const { locale } = useLocale()
  const { confirm, confirmDialog } = useConfirm()

  const [open, setOpen] = useState(false)
  const [years, setYears] = useState<YearOption[]>([])
  const [sourceYearId, setSourceYearId] = useState("")
  const [targetYearId, setTargetYearId] = useState("")
  const [threshold, setThreshold] = useState("75")
  const [sourceClasses, setSourceClasses] = useState<ClassLite[]>([])
  const [targetClasses, setTargetClasses] = useState<ClassLite[]>([])
  // C9 — which year each class list was loaded FOR. The lists are cleared the
  // moment a year changes, so a stale list can never render or feed the
  // suggestion, and the suggestion only runs when both lists genuinely belong
  // to the selected years.
  const [sourceClassesYear, setSourceClassesYear] = useState<string | null>(null)
  const [targetClassesYear, setTargetClassesYear] = useState<string | null>(null)
  const [mappings, setMappings] = useState<Mapping[]>([])
  // The year pair the current mappings were suggested FOR (state, not a ref:
  // the year-change effects reset it, and state keeps the hooks lint happy).
  const [suggestedPair, setSuggestedPair] = useState<string | null>(null)
  const [decisions, setDecisions] = useState<Decision[] | null>(null)
  const [counts, setCounts] = useState<Counts | null>(null)
  // Staff's choice for each student in manual review. No entry = not decided.
  const [reviews, setReviews] = useState<Record<string, Review>>({})
  const [previewing, setPreviewing] = useState(false)
  // T2: the plan counted first — taken, coming and free per target class.
  const [seatPlan, setSeatPlan] = useState<{ toClassId: string; capacity: number; taken: number; coming: number; free: number }[]>([])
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

  // D4 — a request token per side: when the year changes while a class list
  // is still in flight, the OLD answer must be ignored (a stale answer once
  // filled the list with classes of a year that is no longer chosen).
  const sourceLoadToken = useRef(0)
  const targetLoadToken = useRef(0)

  const loadClasses = useCallback(async (yearId: string, which: "source" | "target") => {
    const token = which === "source" ? ++sourceLoadToken.current : ++targetLoadToken.current
    const clear = () => {
      if (which === "source") {
        setSourceClasses([])
        setSourceClassesYear(null)
      } else {
        setTargetClasses([])
        setTargetClassesYear(null)
      }
    }
    // Changing the year empties the list at once — the old year's classes are
    // gone for good, even while the new year's classes are still loading.
    clear()
    if (!yearId) return
    try {
      const rows = await apiRequest<ClassesResponse[]>(`/api/v1/classes?yearId=${yearId}`)
      // A newer load superseded this one — the answer is for a year that is
      // no longer chosen, so drop it entirely.
      const current = which === "source" ? sourceLoadToken.current : targetLoadToken.current
      if (token !== current) return
      const mapped = rows.map((c) => ({
        id: c.id,
        name: c.name,
        nameAr: c.nameAr,
        gradeLevelId: c.gradeLevelId,
        gradeLevel: c.gradeLevel,
      }))
      if (which === "source") {
        setSourceClasses(mapped)
        setSourceClassesYear(yearId)
      } else {
        setTargetClasses(mapped)
        setTargetClassesYear(yearId)
      }
    } catch (err) {
      const current = which === "source" ? sourceLoadToken.current : targetLoadToken.current
      if (token === current) toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    }
  }, [t.common.errorGeneric])

  useEffect(() => {
    if (!open) return
    setDecisions(null)
    setCounts(null)
    // The mappings name classes of the old year pair — they die with it, and
    // the suggestion must run again for the pair the staff selects next.
    setMappings([])
    setSuggestedPair(null)
    loadClasses(sourceYearId, "source")
  }, [open, sourceYearId, loadClasses])

  useEffect(() => {
    if (!open) return
    setDecisions(null)
    setCounts(null)
    setMappings([])
    setSuggestedPair(null)
    loadClasses(targetYearId, "target")
  }, [open, targetYearId, loadClasses])

  // Auto-suggest mappings when both class sets are loaded. Suggest ONCE per
  // year pair: the effect can re-run (React strict mode reloads effects in
  // dev, and the class lists settle late), and re-suggesting must never
  // overwrite mappings the staff has already changed by hand. Changing the
  // year pair suggests again for the new pair.
  useEffect(() => {
    if (!sourceYearId || !targetYearId) return
    // C9 — suggest only when both lists genuinely belong to the selected
    // years; a cleared or still-loading list never suggests.
    if (sourceClassesYear !== sourceYearId || targetClassesYear !== targetYearId) return
    if (sourceClasses.length === 0 || targetClasses.length === 0) return
    const pair = `${sourceYearId}->${targetYearId}`
    if (suggestedPair === pair) return
    setSuggestedPair(pair)
    // Union of source-year and target-year grade levels (deduplicated by id) so
    // grades that exist only in the target year are still matched by level.
    const gradeLevels = [...new Map([...sourceClasses, ...targetClasses].map((c) => [c.gradeLevel.id, c.gradeLevel])).values()]
    setMappings(suggestMappings(sourceClasses, gradeLevels, targetClasses))
  }, [sourceYearId, targetYearId, sourceClasses, targetClasses, sourceClassesYear, targetClassesYear, suggestedPair])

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

  const inReview = (decisions ?? []).filter((d) => d.decision === "MANUAL_REVIEW")
  const decided = (decisions ?? []).filter((d) => d.decision !== "MANUAL_REVIEW")
  const studentName = (d: Decision) => (locale === "ar" && d.fullNameAr ? d.fullNameAr : d.fullName)

  async function preview() {
    setPreviewing(true)
    try {
      const res = await apiRequest<{ dryRun: boolean; decisions: Decision[]; counts: Counts; seatPlan?: { toClassId: string; capacity: number; taken: number; coming: number; free: number }[] }>(
        "/api/v1/students/promote",
        {
          method: "POST",
          body: JSON.stringify({
            sourceYearId,
            targetYearId,
            mappings,
            minAttendancePct: parseAttendanceThreshold(threshold),
            dryRun: true,
          }),
        }
      )
      setDecisions(res.decisions)
      setCounts(res.counts)
      setSeatPlan(res.seatPlan ?? [])
      setReviews({})
    } catch (err) {
      if (err instanceof ApiError) toast.error(err.message)
      else toast.error(t.common.errorGeneric)
    } finally {
      setPreviewing(false)
    }
  }

  async function commit(overCapacity = false) {
    setCommitting(true)
    try {
      const res = await apiRequest<{ promoted: number; decisions: Decision[]; counts: Counts }>(
        "/api/v1/students/promote",
        {
          method: "POST",
          body: JSON.stringify({
            sourceYearId,
            targetYearId,
            mappings,
            minAttendancePct: parseAttendanceThreshold(threshold),
            dryRun: false,
            overCapacity: overCapacity || undefined,
            reviews: Object.entries(reviews).map(([studentId, decision]) => ({ studentId, decision })),
          }),
        }
      )
      toast.success(`${p.committed}: ${res.promoted}`)
      const notPlaced = res.decisions.filter((d) => d.reason === "NO_RETENTION_CLASS").length
      if (notPlaced > 0) toast.warning(`${p.rNoTarget}: ${notPlaced}`)
      if (res.counts.manualReview > 0) toast.warning(p.reviewLeft.replace("{count}", String(res.counts.manualReview)))
      setOpen(false)
      setDecisions(null)
      setCounts(null)
    } catch (err) {
      // T2: the plan was over capacity — with classes:manage the screen asks
      // once whether to promote over it.
      if (err instanceof ApiError && err.code === "CLASS_FULL" && canManageClasses) {
        confirm({
          title: p.classFull,
          description: p.overCapacityQuestion,
          confirmLabel: p.fillOverCapacity,
          onConfirm: async () => {
            await commit(true)
          },
        })
        setCommitting(false)
        return
      }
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
              {inReview.length > 0 && (
                <section className="space-y-2 rounded-lg border p-3" aria-labelledby="manual-review" data-testid="manual-review">
                  <h3 id="manual-review" className="text-sm font-semibold">
                    {p.reviewTitle} ({inReview.length})
                  </h3>
                  <p className="text-muted-foreground text-sm">{p.reviewHint}</p>
                  <ul className="max-h-48 divide-y overflow-y-auto">
                    {inReview.map((d) => (
                      <li key={d.studentId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                        <span>
                          {studentName(d)}
                          <span className="text-muted-foreground block text-xs">{className(d.fromClassId, sourceClasses)}</span>
                        </span>
                        <Select
                          value={reviews[d.studentId] ?? "LATER"}
                          onValueChange={(v) =>
                            setReviews((current) => {
                              const next = { ...current }
                              if (v === "LATER") delete next[d.studentId]
                              else next[d.studentId] = v as Review
                              return next
                            })
                          }
                        >
                          <SelectTrigger className="w-44" aria-label={`${p.colDecision}: ${studentName(d)}`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="LATER">{p.reviewLater}</SelectItem>
                            <SelectItem value="PROMOTE">{p.dPromote}</SelectItem>
                            <SelectItem value="HELD_BACK">{p.dHeldBack}</SelectItem>
                          </SelectContent>
                        </Select>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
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
                    {decided.map((d) => (
                      <tr key={d.studentId} className="border-t">
                        <td className="p-2">
                          {studentName(d)}
                          {d.reason && <div className="text-muted-foreground text-xs">{reasonLabel(d.reason)}</div>}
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

          {/* T2: the whole plan counted first — nothing moves by itself. */}
          {seatPlan.length > 0 && (
            <div className="text-sm">
              <p className="text-muted-foreground mb-1 text-xs font-medium">{p.seatPlanTitle}</p>
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-muted-foreground border-b">
                    <th className="p-1.5 text-start font-medium">{p.className}</th>
                    <th className="p-1.5 text-end font-medium">{p.takenSeats}</th>
                    <th className="p-1.5 text-end font-medium">{p.comingSeats}</th>
                    <th className="p-1.5 text-end font-medium">{p.freeSeats}</th>
                  </tr>
                </thead>
                <tbody>
                  {seatPlan.map((r) => {
                    const cls = targetClasses.find((c) => c.id === r.toClassId)
                    return (
                      <tr key={r.toClassId} className="border-b last:border-0">
                        <td className="p-1.5">{cls?.name ?? r.toClassId}</td>
                        <td className="p-1.5 text-end">{r.taken}</td>
                        <td className="p-1.5 text-end">{r.coming}</td>
                        <td className={`p-1.5 text-end ${r.free <= 0 ? "text-destructive font-semibold" : ""}`}>{r.free}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={preview} disabled={previewing || !sourceYearId || !targetYearId || mappings.length === 0}>
              {previewing ? t.common.loading : p.preview}
            </Button>
            <Button onClick={() => void commit()} disabled={committing || !decisions || decisions.length === 0}>
              {committing ? t.common.saving : p.commit}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {confirmDialog}
    </>
  )
}
