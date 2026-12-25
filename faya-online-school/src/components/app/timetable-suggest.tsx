"use client"

import { useEffect, useRef, useState } from "react"
import { Wand2, Plus, Trash2 } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { useT, useLocale } from "@/components/app/locale-provider"
import { useConfirm } from "@/components/app/confirm"
import { apiRequest } from "@/components/app/api-client"
import { SCHOOL_DAYS } from "@/lib/timetable"
import type { SuggestSlot, SuggestUnplaced } from "@/lib/timetable-suggest"

interface ClassOption {
  id: string
  name: string
  nameAr: string
}
interface ClassSubjectOption {
  id: string
  classRoomId: string
  subjectName: string
  subjectNameAr: string
  teacherName: string | null
  weeklyHours: number
}
interface SlotRow {
  id: string
  dayOfWeek: number
  startTime: string
  endTime: string
  room: string | null
  subject: string
  subjectAr: string
  classSubjectId: string
}

const hhmmToMinutes = (v: string): number => {
  const [h, m] = v.split(":").map((x) => parseInt(x, 10))
  if (Number.isNaN(h) || Number.isNaN(m)) return -1
  return h * 60 + m
}

const minutesToHHmm = (v: number): string =>
  `${String(Math.floor(v / 60)).padStart(2, "0")}:${String(v % 60).padStart(2, "0")}`

/**
 * FUT-08 part 1 — suggest a timetable by fixed rules for one or more
 * classes. The suggestion shows beside the present timetable; nothing is
 * saved until staff confirm, and the save re-checks every clash and refuses
 * with a clear message when the timetable changed meanwhile.
 */
export function TimetableSuggest({
  classes,
  classSubjects,
  onSaved,
}: {
  classes: ClassOption[]
  classSubjects: ClassSubjectOption[]
  onSaved?: () => void
}) {
  const t = useT()
  const { locale } = useLocale()
  const s = t.timetableSuggest
  const tt = t.timetable

  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const [days, setDays] = useState<Set<number>>(new Set(SCHOOL_DAYS))
  const [periods, setPeriods] = useState([
    { startTime: "08:00", endTime: "08:45" },
    { startTime: "08:55", endTime: "09:40" },
    { startTime: "09:50", endTime: "10:35" },
  ])
  const [lessons, setLessons] = useState<Record<string, string>>({})
  // Room per subject, prefilled from the subject's present lessons so saving
  // a suggestion keeps the rooms instead of erasing them.
  const [rooms, setRooms] = useState<Record<string, string>>({})
  const prefetchedClasses = useRef<Set<string>>(new Set())
  useEffect(() => {
    for (const classRoomId of chosen) {
      if (prefetchedClasses.current.has(classRoomId)) continue
      prefetchedClasses.current.add(classRoomId)
      apiRequest<{ items: SlotRow[] }>(`/api/v1/timetable?classRoomId=${classRoomId}`)
        .then((data) => {
          setRooms((prev) => {
            const next = { ...prev }
            for (const row of data.items) {
              if (row.classSubjectId && row.room && next[row.classSubjectId] === undefined) {
                next[row.classSubjectId] = row.room
              }
            }
            return next
          })
        })
        .catch(() => {
          // Prefill is best-effort; the box stays editable.
        })
    }
  }, [chosen])
  const [suggesting, setSuggesting] = useState(false)
  const [saving, setSaving] = useState(false)
  const { confirm, confirmDialog } = useConfirm()
  const [result, setResult] = useState<{
    slots: SuggestSlot[]
    unplaced: SuggestUnplaced[]
    signature: string
    currentByClass: Record<string, SlotRow[]>
  } | null>(null)

  const dayName = (d: number) => tt[`days${d}` as keyof typeof tt] as string
  const nameOf = (c: ClassOption) => (locale === "ar" ? c.nameAr : c.name)

  const chosenSubjects = classSubjects.filter((cs) => chosen.has(cs.classRoomId))
  const classNameOf = (id: string) => {
    const c = classes.find((x) => x.id === id)
    return c ? nameOf(c) : id
  }

  function toggle<T>(set: Set<T>, value: T, setter: (v: Set<T>) => void) {
    const next = new Set(set)
    if (next.has(value)) next.delete(value)
    else next.add(value)
    setter(next)
  }

  async function suggest() {
    if (chosen.size === 0) return
    // Refuse overlapping or repeated lesson times before calling the API —
    // sorted by start, every time must start at or after the latest end.
    const sorted = [...periods].sort((a, b) => hhmmToMinutes(a.startTime) - hhmmToMinutes(b.startTime))
    let latestEnd = -1
    for (const p of sorted) {
      const end = hhmmToMinutes(p.endTime)
      if (end <= hhmmToMinutes(p.startTime) || (latestEnd >= 0 && hhmmToMinutes(p.startTime) < latestEnd)) {
        toast.error(s.timesOverlap)
        return
      }
      if (end > latestEnd) latestEnd = end
    }
    setSuggesting(true)
    try {
      const data = await apiRequest<{
        slots: SuggestSlot[]
        unplaced: SuggestUnplaced[]
        signature: string
      }>("/api/v1/timetable/suggest", {
        method: "POST",
        body: JSON.stringify({
          classRoomIds: [...chosen],
          days: [...days],
          periods,
          requirements: chosenSubjects.map((cs) => {
            // An empty box means the subject's default; 0 means 0 lessons.
            const raw = lessons[cs.id] ?? ""
            const parsed = parseInt(raw, 10)
            const lessonsPerWeek = raw === "" || Number.isNaN(parsed) ? cs.weeklyHours || 1 : Math.max(0, parsed)
            return {
              classSubjectId: cs.id,
              lessonsPerWeek,
              room: rooms[cs.id]?.trim() || "",
            }
          }),
        }),
      })
      // The present timetable of every chosen class, for the side-by-side view.
      const currentByClass: Record<string, SlotRow[]> = {}
      await Promise.all(
        [...chosen].map(async (classRoomId) => {
          const rows = await apiRequest<{ items: SlotRow[] }>(`/api/v1/timetable?classRoomId=${classRoomId}`)
          currentByClass[classRoomId] = rows.items
        })
      )
      setResult({ ...data, currentByClass })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSuggesting(false)
    }
  }

  async function saveNow() {
    if (!result) return
    setSaving(true)
    try {
      const data = await apiRequest<{ saved: number }>("/api/v1/timetable/save-suggestion", {
        method: "POST",
        body: JSON.stringify({ slots: result.slots, signature: result.signature, classRoomIds: [...chosen] }),
      })
      toast.success(`${s.saved}: ${data.saved}`)
      setResult(null)
      onSaved?.()
    } catch (err) {
      // 409 TIMETABLE_CHANGED / TIMETABLE_CLASH: the timetable moved under
      // the suggestion — staff must suggest again against the new state.
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
      setResult(null)
    } finally {
      setSaving(false)
    }
  }

  // A suggestion that placed nothing must not be saved: the API refuses it
  // with 422 and the button is disabled. When some lessons could not be
  // placed, staff confirm exactly how many will be missing before saving.
  const totalMissing = result ? result.unplaced.reduce((n, u) => n + Math.max(0, u.wanted - u.placed), 0) : 0
  function askSave() {
    if (!result || result.slots.length === 0) return
    if (totalMissing > 0) {
      confirm({
        title: s.missingConfirmTitle,
        description: s.missingConfirmDescription.replace("{n}", String(totalMissing)),
        confirmLabel: s.save,
        onConfirm: saveNow,
      })
      return
    }
    saveNow()
  }

  // "Add a time" adds the NEXT free time: a 10-minute break after the latest
  // end, lasting as long as that latest period — never a time that overlaps
  // or repeats an existing one.
  function addNextTime() {
    setPeriods((ps) => {
      if (ps.length === 0) return [{ startTime: "08:00", endTime: "08:45" }]
      const last = ps.reduce((a, b) => (hhmmToMinutes(b.endTime) > hhmmToMinutes(a.endTime) ? b : a))
      const duration = Math.max(15, hhmmToMinutes(last.endTime) - hhmmToMinutes(last.startTime))
      const start = hhmmToMinutes(last.endTime) + 10
      return [...ps, { startTime: minutesToHHmm(start), endTime: minutesToHHmm(start + duration) }]
    })
  }

  const unplacedReason = (r: SuggestUnplaced) =>
    r.reason === "TOO_FEW_PERIODS" ? s.reasonTooFew : r.reason === "TIME_LIMIT" ? s.reasonTime : s.reasonNoSlot

  const slotCard = (key: string, subject: string, start: string, end: string, room: string | null, suggested = false) => (
    <div key={key} className="rounded-md border px-2.5 py-2" {...(suggested ? { "data-testid": "suggested-slot" } : {})}>
      <div className="flex items-baseline justify-between gap-2" dir="ltr">
        <span className="font-mono text-xs font-semibold">
          {start}–{end}
        </span>
        {room && <span className="text-muted-foreground text-xs">{room}</span>}
      </div>
      <div className="mt-0.5 truncate text-sm font-medium">{subject}</div>
    </div>
  )

  return (
    <Card data-testid="timetable-suggest">
      <CardContent className="pt-6">
        <div className="mb-4 flex items-center gap-2">
          <Wand2 className="text-primary size-4" />
          <div>
            <h2 className="font-display text-base font-semibold">{s.title}</h2>
            <p className="text-muted-foreground text-xs">{s.subtitle}</p>
          </div>
        </div>

        <div className="grid gap-4">
          <div className="space-y-1.5">
            <Label>{s.chooseClasses}</Label>
            <div className="flex flex-wrap gap-2">
              {classes.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => toggle(chosen, c.id, setChosen)}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs ${chosen.has(c.id) ? "border-primary bg-primary/5 font-medium" : "text-muted-foreground"}`}
                >
                  {nameOf(c)}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label>{s.chooseDays}</Label>
              <div className="flex flex-wrap gap-2">
                {SCHOOL_DAYS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => toggle(days, d, setDays)}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs ${days.has(d) ? "border-primary bg-primary/5 font-medium" : "text-muted-foreground"}`}
                  >
                    {dayName(d)}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>
                {s.periods} <span className="text-muted-foreground text-xs">({s.periodsHint})</span>
              </Label>
              <div className="space-y-1.5">
                {periods.map((p, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <Input
                      type="time"
                      dir="ltr"
                      aria-label={`${s.periods} ${i + 1} — ${tt.startTime}`}
                      className="w-28"
                      value={p.startTime}
                      onChange={(e) => setPeriods((ps) => ps.map((x, j) => (j === i ? { ...x, startTime: e.target.value } : x)))}
                    />
                    <span className="text-muted-foreground">–</span>
                    <Input
                      type="time"
                      dir="ltr"
                      aria-label={`${s.periods} ${i + 1} — ${tt.endTime}`}
                      className="w-28"
                      value={p.endTime}
                      onChange={(e) => setPeriods((ps) => ps.map((x, j) => (j === i ? { ...x, endTime: e.target.value } : x)))}
                    />
                    {periods.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={t.common.delete}
                        onClick={() => setPeriods((ps) => ps.filter((_, j) => j !== i))}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    )}
                  </div>
                ))}
                <Button type="button" variant="outline" size="sm" onClick={addNextTime}>
                  <Plus className="size-3.5" /> {s.addPeriod}
                </Button>
              </div>
            </div>
          </div>

          {chosenSubjects.length > 0 && (
            <div className="space-y-1.5">
              <Label>{s.lessonsPerWeek}</Label>
              <div className="grid gap-2 md:grid-cols-2">
                {chosenSubjects.map((cs) => (
                  <div key={cs.id} className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{locale === "ar" ? cs.subjectNameAr : cs.subjectName}</div>
                      <div className="text-muted-foreground truncate text-xs">
                        {classNameOf(cs.classRoomId)}
                        {cs.teacherName ? ` · ${cs.teacherName}` : ""}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Input
                        type="text"
                        dir="ltr"
                        maxLength={40}
                        className="w-24"
                        placeholder={tt.room}
                        aria-label={`${tt.room}: ${locale === "ar" ? cs.subjectNameAr : cs.subjectName}`}
                        value={rooms[cs.id] ?? ""}
                        onChange={(e) => setRooms((r) => ({ ...r, [cs.id]: e.target.value }))}
                      />
                      <Input
                        type="number"
                        dir="ltr"
                        min={0}
                        max={30}
                        className="w-20"
                        aria-label={`${s.lessonsPerWeek}: ${locale === "ar" ? cs.subjectNameAr : cs.subjectName}`}
                        value={lessons[cs.id] ?? String(cs.weeklyHours || 1)}
                        onChange={(e) => setLessons((l) => ({ ...l, [cs.id]: e.target.value }))}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div>
            <Button onClick={suggest} disabled={suggesting || chosen.size === 0 || periods.length === 0}>
              {suggesting ? t.common.loading : s.suggest}
            </Button>
          </div>
        </div>

        {result && (
          <div className="mt-6 space-y-4" data-testid="timetable-suggestion">
            <p className="text-muted-foreground text-xs">{s.replaces}</p>

            {[...chosen].map((classRoomId) => {
              const suggested = result.slots.filter((x) => x.classRoomId === classRoomId)
              const current = result.currentByClass[classRoomId] ?? []
              return (
                <div key={classRoomId} className="space-y-2">
                  <h3 className="text-sm font-semibold">{classNameOf(classRoomId)}</h3>
                  <div className="grid gap-4 lg:grid-cols-2">
                    <div>
                      <div className="text-muted-foreground mb-1 text-xs font-medium uppercase">{s.current}</div>
                      {current.length === 0 ? (
                        <p className="text-muted-foreground text-sm">{tt.noSlots}</p>
                      ) : (
                        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
                          {SCHOOL_DAYS.map((day) => (
                            <div key={day} className="rounded-lg border p-2">
                              <div className="bg-muted/60 mb-1.5 rounded px-2 py-1 text-xs font-semibold">{dayName(day)}</div>
                              <div className="space-y-1.5">
                                {current
                                  .filter((x) => x.dayOfWeek === day)
                                  .map((x) => slotCard(x.id, locale === "ar" ? x.subjectAr : x.subject, x.startTime, x.endTime, x.room))}
                                {current.filter((x) => x.dayOfWeek === day).length === 0 && <div className="text-muted-foreground text-xs">—</div>}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    <div>
                      <div className="text-muted-foreground mb-1 text-xs font-medium uppercase">{s.suggested}</div>
                      {suggested.length === 0 ? (
                        <p className="text-muted-foreground text-sm">{tt.noSlots}</p>
                      ) : (
                        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
                          {[...days].sort((a, b) => a - b).map((day) => (
                            <div key={day} className="rounded-lg border border-dashed p-2">
                              <div className="bg-muted/60 mb-1.5 rounded px-2 py-1 text-xs font-semibold">{dayName(day)}</div>
                              <div className="space-y-1.5">
                                {suggested
                                  .filter((x) => x.dayOfWeek === day)
                                  .map((x, i) => {
                                    const cs = chosenSubjects.find((c) => c.id === x.classSubjectId)
                                    return slotCard(`${x.classSubjectId}-${i}`, cs ? (locale === "ar" ? cs.subjectNameAr : cs.subjectName) : x.classSubjectId, x.startTime, x.endTime, x.room, true)
                                  })}
                                {suggested.filter((x) => x.dayOfWeek === day).length === 0 && <div className="text-muted-foreground text-xs">—</div>}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}

            <div className="space-y-1.5">
              <Label>{s.unplaced}</Label>
              {result.unplaced.length === 0 ? (
                <p className="text-muted-foreground text-sm">{s.unplacedNone}</p>
              ) : (
                <ul className="space-y-1" data-testid="timetable-unplaced">
                  {result.unplaced.map((u) => (
                    <li key={u.classSubjectId} className="flex flex-wrap items-center gap-2 text-sm">
                      <Badge variant="warning">{unplacedReason(u)}</Badge>
                      <span>
                        {u.subjectName} · {classNameOf(u.classRoomId)} — {u.placed}/{u.wanted}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="flex gap-2">
              <Button
                onClick={askSave}
                disabled={saving || result.slots.length === 0}
                title={result.slots.length === 0 ? s.nothingToSave : undefined}
              >
                {saving ? t.common.saving : s.save}
              </Button>
              <Button variant="outline" onClick={() => setResult(null)}>
                {s.discard}
              </Button>
            </div>
          </div>
        )}
      </CardContent>
      {confirmDialog}
    </Card>
  )
}
