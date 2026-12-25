"use client"

import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PortalSection, PortalEmpty, usePortalResource, loadJson } from "@/components/app/portal/portal-shell"
import { useT, useLocale } from "@/components/app/locale-provider"
import { useConfirm } from "@/components/app/confirm"

interface ClassSubjectPair {
  id: string
  classRoom: { id: string; name: string; nameAr: string }
  subject: { id: string; name: string; nameAr: string }
}

interface DraftPayload {
  date: string
  slots: { startTime: string; endTime: string; room: string | null }[]
  courses: { id: string; title: string; titleAr: string | null; lessons: { id: string; title: string; titleAr: string | null; materialUrl: string | null }[] }[]
}

interface PlanRow {
  id: string
  date: string
  goals: string
  steps: string
  materials: string | null
  homework: string | null
  notes: string | null
  classRoom: { id: string; name: string; nameAr: string }
  subject: { id: string; name: string; nameAr: string }
}

interface PlanFields {
  goals: string
  steps: string
  materials: string
  homework: string
  notes: string
}

const EMPTY_FIELDS: PlanFields = { goals: "", steps: "", materials: "", homework: "", notes: "" }

function today(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/**
 * C8 — lesson plans on the teacher portal. The plan starts from the timetable
 * slot of the chosen day and the class's course lessons, then the teacher
 * fills goals, steps, materials, homework and notes. Rule-generated
 * scaffolding — the card never mentions or pretends to call any model.
 */
export function TeacherLessonPlansCard() {
  const t = useT()
  const lp = t.teacherLessonPlans
  const { locale } = useLocale()
  const { confirm, confirmDialog } = useConfirm()
  const pickName = (en: string, ar: string | null | undefined) => (locale === "ar" && ar ? ar : en)

  const [pairId, setPairId] = useState<string>("")
  const [date, setDate] = useState<string>(today())
  const [draft, setDraft] = useState<DraftPayload | null>(null)
  const [fields, setFields] = useState<PlanFields>(EMPTY_FIELDS)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingClassSubject, setEditingClassSubject] = useState<{ classRoomId: string; subjectId: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const pairsResource = usePortalResource<{ classSubjects: ClassSubjectPair[] }>(() =>
    loadJson("/api/v1/lesson-plans/classes")
  )
  const plansResource = usePortalResource<{ plans: PlanRow[] }>(() => loadJson("/api/v1/lesson-plans"))

  if (pairsResource.loading || plansResource.loading) return null
  if (pairsResource.error || !pairsResource.data || pairsResource.data.classSubjects.length === 0) return null
  const pairs = pairsResource.data.classSubjects

  const reloadPlans = () => plansResource.refetch()
  const pair = pairs.find((p) => `${p.classRoom.id}/${p.subject.id}` === pairId) ?? null

  async function loadDraft() {
    if (!pair) return
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(
        `/api/v1/lesson-plans/draft?classRoomId=${pair.classRoom.id}&subjectId=${pair.subject.id}&date=${date}`
      )
      const json = await res.json()
      if (json?.error?.code === "NOT_TEACHING") {
        setError(lp.notTeaching)
        return
      }
      if (!res.ok || !json?.ok) throw new Error(json?.error?.message ?? "draft failed")
      setDraft(json.data as DraftPayload)
    } catch {
      setError(lp.error)
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      const editing = editingId !== null
      // D4 — when a plan is being edited, its class and subject come from the
      // plan itself (editingClassSubject): the picker may be empty, and Edit
      // followed by Update used to do nothing unless a pair was picked first.
      const activePair =
        editing
          ? editingClassSubject
          : pair
            ? { classRoomId: pair.classRoom.id, subjectId: pair.subject.id }
            : null
      if (!activePair) return
      const res = await fetch(editing ? `/api/v1/lesson-plans/${editingId}` : "/api/v1/lesson-plans", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          editing
            ? { goals: fields.goals, steps: fields.steps, materials: fields.materials || null, homework: fields.homework || null, notes: fields.notes || null }
            : { classRoomId: activePair.classRoomId, subjectId: activePair.subjectId, date, ...fields, materials: fields.materials || undefined, homework: fields.homework || undefined, notes: fields.notes || undefined }
        ),
      })
      const json = await res.json()
      if (json?.error?.code === "NOT_TEACHING") {
        setError(lp.notTeaching)
        return
      }
      // D4 — a plan for that day already exists: say it in plain words.
      if (json?.error?.code === "PLAN_EXISTS") {
        setError(lp.planExists)
        return
      }
      if (!res.ok || !json?.ok) throw new Error(json?.error?.message ?? "save failed")
      setMessage(editing ? lp.updated : lp.saved)
      setEditingId(null)
      setEditingClassSubject(null)
      setFields(EMPTY_FIELDS)
      setDraft(null)
      reloadPlans()
    } catch {
      setError(lp.error)
    } finally {
      setBusy(false)
    }
  }

  function editPlan(plan: PlanRow) {
    setEditingId(plan.id)
    setEditingClassSubject({ classRoomId: plan.classRoom.id, subjectId: plan.subject.id })
    setFields({ goals: plan.goals, steps: plan.steps, materials: plan.materials ?? "", homework: plan.homework ?? "", notes: plan.notes ?? "" })
    setDate(String(plan.date).slice(0, 10))
    setMessage(null)
    setError(null)
  }

  async function deletePlan(id: string) {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`/api/v1/lesson-plans/${id}`, { method: "DELETE" })
      const json = await res.json()
      if (!res.ok || !json?.ok) throw new Error(json?.error?.message ?? "delete failed")
      if (editingId === id) {
        setEditingId(null)
        setEditingClassSubject(null)
        setFields(EMPTY_FIELDS)
      }
      reloadPlans()
    } catch {
      setError(lp.error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <PortalSection title={lp.title}>
      <div className="space-y-3" data-testid="teacher-lesson-plans">
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-48">
            <label className="text-muted-foreground mb-1 block text-xs">{lp.classSubject}</label>
            <Select
              value={editingId ? `${editingClassSubject?.classRoomId}/${editingClassSubject?.subjectId}` : pairId}
              onValueChange={(v) => {
                if (!editingId) setPairId(v)
              }}
              disabled={Boolean(editingId)}
            >
              <SelectTrigger className="w-full" data-testid="lesson-plans-class">
                <SelectValue placeholder={lp.classSubject} />
              </SelectTrigger>
              <SelectContent>
                {pairs.map((p) => (
                  <SelectItem key={p.id} value={`${p.classRoom.id}/${p.subject.id}`}>
                    {`${pickName(p.classRoom.name, p.classRoom.nameAr)} — ${pickName(p.subject.name, p.subject.nameAr)}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="text-muted-foreground mb-1 block text-xs">{lp.date}</label>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} disabled={Boolean(editingId)} data-testid="lesson-plans-date" className="w-40" />
          </div>
          {!editingId && (
            <Button size="sm" variant="outline" onClick={loadDraft} disabled={busy || !pair} data-testid="lesson-plans-draft">
              {lp.loadDraft}
            </Button>
          )}
        </div>

        {draft && (
          <div className="bg-muted/40 space-y-1 rounded-md border p-3 text-xs" data-testid="lesson-plans-draft-info">
            {draft.slots.length > 0 ? (
              draft.slots.map((s, i) => (
                <p key={i}>
                  {lp.draftSlot.replace("{time}", `${s.startTime}–${s.endTime}`).replace("{room}", s.room ?? "—")}
                </p>
              ))
            ) : (
              <p>{lp.draftNoSlot}</p>
            )}
            {draft.courses.some((c) => c.lessons.length > 0) && (
              <div>
                <p className="font-medium">{lp.draftLessons}</p>
                <ul className="list-disc pl-4">
                  {draft.courses.flatMap((c) =>
                    c.lessons.map((l) => (
                      <li key={l.id}>{l.titleAr ? `${l.title} — ${l.titleAr}` : l.title}</li>
                    ))
                  )}
                </ul>
              </div>
            )}
          </div>
        )}

        <div className="grid gap-2">
          <label className="text-xs">
            <span className="text-muted-foreground">{lp.goals}</span>
            <textarea className="border-input mt-1 w-full rounded-md border p-2 text-sm" rows={2} value={fields.goals} onChange={(e) => setFields((f) => ({ ...f, goals: e.target.value }))} data-testid="lesson-plans-goals" />
          </label>
          <label className="text-xs">
            <span className="text-muted-foreground">{lp.steps}</span>
            <textarea className="border-input mt-1 w-full rounded-md border p-2 text-sm" rows={3} value={fields.steps} onChange={(e) => setFields((f) => ({ ...f, steps: e.target.value }))} data-testid="lesson-plans-steps" />
          </label>
          <label className="text-xs">
            <span className="text-muted-foreground">{lp.materials}</span>
            <textarea className="border-input mt-1 w-full rounded-md border p-2 text-sm" rows={2} value={fields.materials} onChange={(e) => setFields((f) => ({ ...f, materials: e.target.value }))} data-testid="lesson-plans-materials" />
          </label>
          <label className="text-xs">
            <span className="text-muted-foreground">{lp.homework}</span>
            <textarea className="border-input mt-1 w-full rounded-md border p-2 text-sm" rows={2} value={fields.homework} onChange={(e) => setFields((f) => ({ ...f, homework: e.target.value }))} data-testid="lesson-plans-homework" />
          </label>
          <label className="text-xs">
            <span className="text-muted-foreground">{lp.notes}</span>
            <textarea className="border-input mt-1 w-full rounded-md border p-2 text-sm" rows={2} value={fields.notes} onChange={(e) => setFields((f) => ({ ...f, notes: e.target.value }))} data-testid="lesson-plans-notes" />
          </label>
        </div>

        <div className="flex items-center gap-2">
          <Button size="sm" onClick={save} disabled={busy || (!editingId && !pair) || !fields.goals || !fields.steps} data-testid="lesson-plans-save">
            {busy ? t.common.loading : editingId ? lp.update : lp.save}
          </Button>
          {editingId && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setEditingId(null)
                setEditingClassSubject(null)
                setFields(EMPTY_FIELDS)
              }}
              disabled={busy}
            >
              {t.common.cancel}
            </Button>
          )}
          {message && <span className="text-emerald-700 text-xs dark:text-emerald-400">{message}</span>}
          {error && <span className="text-destructive text-xs">{error}</span>}
        </div>

        <div>
          <p className="text-muted-foreground mb-1 text-xs font-medium">{lp.plans}</p>
          {(plansResource.data?.plans ?? []).length === 0 ? (
            <PortalEmpty title={lp.noPlans} />
          ) : (
            <ul className="space-y-1" data-testid="lesson-plans-list">
              {(plansResource.data?.plans ?? []).map((plan) => (
                <li key={plan.id} className="border-border flex items-center justify-between gap-2 border-b pb-1 text-xs last:border-0">
                  <span>
                    <span className="font-medium" dir="ltr">
                      {String(plan.date).slice(0, 10)}
                    </span>{" "}
                    — {pickName(plan.classRoom.name, plan.classRoom.nameAr)} — {pickName(plan.subject.name, plan.subject.nameAr)}: {plan.goals.slice(0, 60)}
                  </span>
                  <span className="flex gap-1">
                    <Button size="sm" variant="outline" onClick={() => editPlan(plan)} disabled={busy} data-testid={`lesson-plans-edit-${plan.id}`}>
                      {lp.edit}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => confirm({ title: lp.deleteConfirm, onConfirm: () => deletePlan(plan.id) })}
                      disabled={busy}
                      data-testid={`lesson-plans-delete-${plan.id}`}
                    >
                      {lp.delete}
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {confirmDialog}
    </PortalSection>
  )
}

