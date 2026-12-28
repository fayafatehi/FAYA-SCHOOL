"use client"

import { useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { useLocale, useT } from "@/components/app/locale-provider"
import { apiRequest } from "@/components/app/api-client"

/**
 * S3: the student's health card. The data loads from the health route only
 * (health:read) — every load is audit-logged server-side with who, when and
 * which student, never the content. Editing needs health:manage. The fields
 * left the general student form, so saving the student's other data can never
 * empty this card.
 */
export function HealthCard({ studentId, canRead, canManage }: { studentId: string; canRead: boolean; canManage: boolean }) {
  const t = useT()
  const { dir } = useLocale()
  const [bloodType, setBloodType] = useState<string | null>(null)
  const [medicalNotes, setMedicalNotes] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState({ bloodType: "", medicalNotes: "" })
  const [saving, setSaving] = useState(false)
  const [denied, setDenied] = useState(false)

  useEffect(() => {
    if (!canRead) return
    apiRequest<{ bloodType: string | null; medicalNotes: string | null }>(`/api/v1/students/${studentId}/health`)
      .then((d) => {
        setBloodType(d.bloodType)
        setMedicalNotes(d.medicalNotes)
      })
.catch(() => setDenied(true))
  }, [studentId, canRead])

  if (!canRead) return null

  function startEdit() {
    setForm({ bloodType: bloodType ?? "", medicalNotes: medicalNotes ?? "" })
    setEditing(true)
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      await apiRequest(`/api/v1/students/${studentId}/health`, { method: "PUT", body: JSON.stringify(form) })
      setBloodType(form.bloodType || null)
      setMedicalNotes(form.medicalNotes || null)
      setEditing(false)
    } catch {
      // the shared api client already toasts the error
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      {denied && <p className="text-muted-foreground text-sm">{t.students.healthUnavailable}</p>}
      {!denied && !editing && (
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <div className="text-muted-foreground text-xs">{t.students.bloodType}</div>
            <div dir="ltr">{bloodType ?? "—"}</div>
          </div>
          <div className="sm:col-span-2">
            <div className="text-muted-foreground text-xs">{t.students.medical}</div>
            <div className="whitespace-pre-wrap" dir={dir}>
              {medicalNotes ?? "—"}
            </div>
          </div>
          {canManage && (
            <div className="sm:col-span-2">
              <Button size="sm" variant="outline" onClick={startEdit}>
                {t.students.healthEdit}
              </Button>
            </div>
          )}
          <p className="text-muted-foreground sm:col-span-2 text-xs">{t.students.healthHint}</p>
        </div>
      )}
      {editing && (
        <form onSubmit={save} className="grid gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="health-blood">{t.students.bloodType}</Label>
            <Input id="health-blood" dir="ltr" maxLength={5} value={form.bloodType} onChange={(e) => setForm({ ...form, bloodType: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="health-medical">{t.students.medical}</Label>
            <Textarea id="health-medical" rows={3} dir={dir} value={form.medicalNotes} onChange={(e) => setForm({ ...form, medicalNotes: e.target.value })} />
          </div>
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={saving}>
              {saving ? t.common.saving : t.common.save}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setEditing(false)}>
              {t.common.cancel}
            </Button>
          </div>
        </form>
      )}
    </div>
  )
}
