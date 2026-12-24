"use client"

import { useCallback, useEffect, useState } from "react"
import { CalendarClock, Plus, Trash2 } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { PageHeader } from "@/components/app/page-header"
import { useConfirm } from "@/components/app/confirm"
import { useT, useLocale } from "@/components/app/locale-provider"
import { apiRequest } from "@/components/app/api-client"
import { TimetableSuggest } from "@/components/app/timetable-suggest"
import { SCHOOL_DAYS } from "@/lib/timetable"

interface ClassOption {
  id: string
  name: string
  nameAr: string
}
interface TeacherOption {
  id: string
  name: string
  nameAr: string
}
interface ClassSubjectOption {
  id: string
  classRoomId: string
  subjectName: string
  subjectNameAr: string
  teacherId: string | null
  teacherName: string | null
  teacherNameAr: string | null
  weeklyHours: number
}
interface SlotRow {
  id: string
  dayOfWeek: number
  startTime: string
  endTime: string
  room: string | null
  classRoomId: string
  className: string
  classNameAr: string
  subject: string
  subjectAr: string
  subjectCode: string
  teacherId: string | null
  teacherName: string | null
  teacherNameAr: string | null
}

type ViewMode = "class" | "teacher"

export function TimetableClient({
  classes,
  teachers,
  classSubjects,
  canManage,
}: {
  classes: ClassOption[]
  teachers: TeacherOption[]
  classSubjects: ClassSubjectOption[]
  canManage: boolean
}) {
  const t = useT()
  const tt = t.timetable
  const { locale } = useLocale()

  const [view, setView] = useState<ViewMode>("class")
  const [classId, setClassId] = useState(classes[0]?.id ?? "")
  const [teacherId, setTeacherId] = useState(teachers[0]?.id ?? "")
  const [slots, setSlots] = useState<SlotRow[]>([])
  const [loading, setLoading] = useState(false)

  const [addOpen, setAddOpen] = useState(false)
  const [form, setForm] = useState({ classSubjectId: "", dayOfWeek: "0", startTime: "08:00", endTime: "08:45", room: "" })
  const [saving, setSaving] = useState(false)
  const { confirm, confirmDialog } = useConfirm()

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams(view === "class" ? { classRoomId: classId } : { teacherId })
      const data = await apiRequest<{ items: SlotRow[] }>(`/api/v1/timetable?${params.toString()}`)
      setSlots(data.items)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setLoading(false)
    }
  }, [view, classId, teacherId, t.common.errorGeneric])

  useEffect(() => {
    load()
  }, [load])

  const selectionSubjects = classSubjects.filter((cs) =>
    view === "class" ? cs.classRoomId === classId : cs.teacherId === teacherId
  )

  async function openAdd() {
    const first = selectionSubjects[0]?.id ?? ""
    setForm((f) => ({ ...f, classSubjectId: first }))
    setAddOpen(true)
  }

  async function submitAdd(e: React.FormEvent) {
    e.preventDefault()
    if (!form.classSubjectId) return
    const cs = classSubjects.find((x) => x.id === form.classSubjectId)
    if (!cs) return
    setSaving(true)
    try {
      await apiRequest("/api/v1/timetable", {
        method: "POST",
        body: JSON.stringify({
          classRoomId: cs.classRoomId,
          classSubjectId: cs.id,
          dayOfWeek: parseInt(form.dayOfWeek, 10),
          startTime: form.startTime,
          endTime: form.endTime,
          room: form.room,
        }),
      })
      toast.success(tt.slotSaved)
      setAddOpen(false)
      load()
    } catch (err) {
      const msg = err instanceof Error ? err.message : t.common.errorGeneric
      toast.error(
        /teacher/i.test(msg)
          ? tt.conflictTeacher
          : /class/i.test(msg)
            ? tt.conflictClass
            : /room/i.test(msg)
              ? tt.conflictRoom
              : msg
      )
    } finally {
      setSaving(false)
    }
  }

  function askDelete(slot: SlotRow) {
    confirm({
      title: `${t.common.delete}: ${locale === "ar" ? slot.subjectAr : slot.subject}`,
      description: `${dayName(slot.dayOfWeek)} · ${slot.startTime}–${slot.endTime}`,
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/timetable/${slot.id}`, { method: "DELETE" })
          toast.success(tt.slotDeleted)
          load()
        } catch (err) {
          toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
        }
      },
    })
  }

  const dayName = (d: number) => tt[`days${d}` as keyof typeof tt] as string
  const slotsByDay = new Map<number, SlotRow[]>()
  for (const s of slots) {
    const arr = slotsByDay.get(s.dayOfWeek) ?? []
    arr.push(s)
    slotsByDay.set(s.dayOfWeek, arr)
  }

  const selectedName =
    view === "class"
      ? (() => {
          const c = classes.find((x) => x.id === classId)
          return c ? (locale === "ar" ? c.nameAr : c.name) : ""
        })()
      : (() => {
          const tc = teachers.find((x) => x.id === teacherId)
          return tc ? (locale === "ar" ? tc.nameAr : tc.name) : ""
        })()

  return (
    <div className="space-y-6">
      <PageHeader
        title={tt.title}
        subtitle={tt.subtitle}
        actions={
          canManage ? (
            <Button onClick={openAdd} disabled={selectionSubjects.length === 0}>
              <Plus className="size-4" /> {tt.addSlot}
            </Button>
          ) : undefined
        }
      />

      <Card>
        <CardContent className="pt-6">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Select value={view} onValueChange={(v) => setView(v as ViewMode)}>
              <SelectTrigger className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="class">{tt.classLabel}</SelectItem>
                <SelectItem value="teacher">{tt.byTeacher}</SelectItem>
              </SelectContent>
            </Select>
            {view === "class" ? (
              <Select value={classId} onValueChange={setClassId}>
                <SelectTrigger className="w-56">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {classes.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {locale === "ar" ? c.nameAr : c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Select value={teacherId} onValueChange={setTeacherId}>
                <SelectTrigger className="w-56">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {teachers.map((tc) => (
                    <SelectItem key={tc.id} value={tc.id}>
                      {locale === "ar" ? tc.nameAr : tc.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <span className="text-muted-foreground ms-auto flex items-center gap-1.5 text-xs">
              <CalendarClock className="size-3.5" /> {selectedName}
            </span>
          </div>

          {loading ? (
            <div className="text-muted-foreground py-8 text-center text-sm">{t.common.loading}</div>
          ) : slots.length === 0 ? (
            <div className="text-muted-foreground py-10 text-center text-sm">{tt.noSlots}</div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
              {SCHOOL_DAYS.map((day) => {
                const daySlots = slotsByDay.get(day) ?? []
                return (
                  <div key={day} className="rounded-lg border">
                    <div className="bg-muted/60 rounded-t-lg border-b px-3 py-2 text-xs font-semibold">
                      {dayName(day)}
                      <span className="text-muted-foreground ms-1 font-normal">· {daySlots.length}</span>
                    </div>
                    <div className="space-y-1.5 p-2">
                      {daySlots.length === 0 && (
                        <div className="text-muted-foreground py-3 text-center text-xs">—</div>
                      )}
                      {daySlots.map((s) => (
                        <div key={s.id} className="group relative rounded-md border px-2.5 py-2">
                          <div className="flex items-baseline justify-between gap-2" dir="ltr">
                            <span className="font-mono text-xs font-semibold">
                              {s.startTime}–{s.endTime}
                            </span>
                            {s.room && <span className="text-muted-foreground text-xs">{s.room}</span>}
                          </div>
                          <div className="mt-0.5 truncate text-sm font-medium">
                            {locale === "ar" ? s.subjectAr : s.subject}
                          </div>
                          {s.teacherName && (
                            <div className="text-muted-foreground truncate text-xs">
                              {locale === "ar" && s.teacherNameAr ? s.teacherNameAr : s.teacherName}
                            </div>
                          )}
                          {view === "teacher" && (
                            <div className="text-muted-foreground truncate text-xs">
                              {locale === "ar" ? s.classNameAr : s.className}
                            </div>
                          )}
                          {canManage && (
                            <button
                              type="button"
                              aria-label={t.common.delete}
                              onClick={() => askDelete(s)}
                              className="text-muted-foreground hover:text-destructive absolute top-1.5 end-1.5 opacity-0 transition-opacity group-hover:opacity-100"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Add slot dialog */}
      <Dialog open={addOpen} onOpenChange={(o) => !o && setAddOpen(false)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{tt.addSlot}</DialogTitle>
            <DialogDescription>{selectedName}</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitAdd} className="grid gap-3">
            <div className="space-y-1.5">
              <Label>{tt.subjectTeacher}</Label>
              <Select value={form.classSubjectId} onValueChange={(v) => setForm({ ...form, classSubjectId: v })}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={t.common.select} />
                </SelectTrigger>
                <SelectContent>
                  {selectionSubjects.map((cs) => (
                    <SelectItem key={cs.id} value={cs.id}>
                      {locale === "ar" ? cs.subjectNameAr : cs.subjectName}
                      {cs.teacherName ? ` — ${locale === "ar" && cs.teacherNameAr ? cs.teacherNameAr : cs.teacherName}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{tt.day}</Label>
                <Select value={form.dayOfWeek} onValueChange={(v) => setForm({ ...form, dayOfWeek: v })}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SCHOOL_DAYS.map((d) => (
                      <SelectItem key={d} value={String(d)}>
                        {dayName(d)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="room">{tt.room}</Label>
                <Input id="room" maxLength={40} value={form.room} onChange={(e) => setForm({ ...form, room: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="start">{tt.startTime}</Label>
                <Input id="start" type="time" dir="ltr" required value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="end">{tt.endTime}</Label>
                <Input id="end" type="time" dir="ltr" required value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
                {t.common.cancel}
              </Button>
              <Button type="submit" disabled={saving || !form.classSubjectId}>
                {saving ? t.common.saving : t.common.create}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {confirmDialog}

      {canManage && (
        <TimetableSuggest classes={classes} classSubjects={classSubjects} onSaved={load} />
      )}
    </div>
  )
}
