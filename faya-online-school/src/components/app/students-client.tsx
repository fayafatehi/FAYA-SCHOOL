"use client"

import Link from "next/link"
import { useCallback, useEffect, useState } from "react"
import { Plus, Eye, Pencil, Trash2 } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { DataTable } from "@/components/app/data-table"
import { PageHeader } from "@/components/app/page-header"
import { PromoteButton } from "@/components/app/promote-dialog"
import { useT, useLocale } from "@/components/app/locale-provider"
import { useConfirm, deleteResource } from "@/components/app/confirm"
import { apiRequest, ApiError } from "@/components/app/api-client"
import { proposeNameParts } from "@/lib/name-search"

interface StudentRow {
  id: string
  studentNo: string
  fullName: string
  fullNameAr: string | null
  gender: string
  status: string
  className: string | null
  guardianPhone: string | null
}

interface ClassOption {
  id: string
  name: string
  nameAr: string
}

const STATUS_VARIANT: Record<string, "success" | "info" | "warning" | "destructive" | "secondary"> = {
  ACTIVE: "success",
  APPLICANT: "info",
  GRADUATED: "secondary",
  SUSPENDED: "warning",
  WITHDRAWN: "destructive",
}

const emptyForm = {
  fullName: "",
  fullNameAr: "",
  firstNameAr: "",
  fatherNameAr: "",
  grandfatherNameAr: "",
  familyNameAr: "",
  gender: "MALE",
  dateOfBirth: "",
  nationality: "",
  address: "",
  bloodType: "",
  medicalNotes: "",
  status: "ACTIVE",
  classRoomId: "",
  guardianName: "",
  guardianPhone: "",
}

export interface StudentForm {
  fullName: string
  fullNameAr: string
  firstNameAr: string
  fatherNameAr: string
  grandfatherNameAr: string
  familyNameAr: string
  gender: string
  dateOfBirth: string
  nationality: string
  address: string
  bloodType?: string
  medicalNotes?: string
  status: string
  classRoomId: string
  guardianName?: string
  guardianPhone?: string
}

/**
 * The exact body the student form sends, for the screen and the tests. Every
 * field of the form is sent, also an empty one: emptying the address or
 * taking a child out of the class is a change too. Health details are sent
 * only for a NEW student; later they belong to the health card. With Arabic
 * parts the server builds the full Arabic name from them; without parts the
 * full Arabic name counts as typed.
 */
export function buildStudentBody(form: StudentForm, editing = false) {
  return {
    fullName: form.fullName,
    fullNameAr: form.fullNameAr,
    firstNameAr: form.firstNameAr,
    fatherNameAr: form.fatherNameAr,
    grandfatherNameAr: form.grandfatherNameAr,
    familyNameAr: form.familyNameAr,
    gender: form.gender,
    dateOfBirth: form.dateOfBirth,
    nationality: form.nationality,
    address: form.address,
    status: form.status,
    classRoomId: form.classRoomId,
    ...(editing
      ? {}
      : {
          bloodType: form.bloodType ?? "",
          medicalNotes: form.medicalNotes ?? "",
          guardianName: form.guardianName ?? "",
          guardianPhone: form.guardianPhone ?? "",
        }),
  }
}

/** The form for a child who is there: the saved parts as they are. A split of
 *  the full name is only proposed, by a button, and never filled in. */
export function studentFormOf(s: Record<string, string | null>): typeof emptyForm {
  return {
    fullName: s.fullName ?? "",
    fullNameAr: s.fullNameAr ?? "",
    firstNameAr: s.firstNameAr ?? "",
    fatherNameAr: s.fatherNameAr ?? "",
    grandfatherNameAr: s.grandfatherNameAr ?? "",
    familyNameAr: s.familyNameAr ?? "",
    gender: s.gender ?? "MALE",
    dateOfBirth: s.dateOfBirth ? String(s.dateOfBirth).slice(0, 10) : "",
    nationality: s.nationality ?? "",
    address: s.address ?? "",
    // S3: blood type and medical notes live on the student page's health card.
    bloodType: "",
    medicalNotes: "",
    status: s.status ?? "ACTIVE",
    classRoomId: s.currentClassRoomId ?? "",
    guardianName: "",
    guardianPhone: "",
  }
}

const PARTS = ["firstNameAr", "fatherNameAr", "grandfatherNameAr", "familyNameAr"] as const

export function StudentsClient({ classes, can, classesManage = false }: { classes: ClassOption[]; can: { create: boolean; update: boolean; delete: boolean }; /** T2: classes:manage — may fill a full class over capacity. */ classesManage?: boolean }) {
  const t = useT()
  const { locale } = useLocale()
  const { confirm, confirmDialog } = useConfirm()

  const [rows, setRows] = useState<StudentRow[]>([])
  const [meta, setMeta] = useState({ page: 1, pages: 1, total: 0 })
  const [search, setSearch] = useState("")
  const [classId, setClassId] = useState("all")
  const [status, setStatus] = useState("all")
  const [loading, setLoading] = useState(true)

  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)
  const hasParts = PARTS.some((k) => form[k].trim() !== "")
  const proposal = proposeNameParts(form.fullNameAr)

  const load = useCallback(
    async (page = 1) => {
      setLoading(true)
      try {
        const params = new URLSearchParams({ page: String(page), pageSize: "10" })
        if (search) params.set("search", search)
        if (classId !== "all") params.set("classId", classId)
        if (status !== "all") params.set("status", status)
        const data = await apiRequest<{ meta: typeof meta; items: StudentRow[] }>(`/api/v1/students?${params}`)
        setRows(data.items)
        setMeta(data.meta)
      } catch (e) {
        toast.error(e instanceof Error ? e.message : t.common.errorGeneric)
      } finally {
        setLoading(false)
      }
    },
    [search, classId, status, t]
  )

  useEffect(() => {
    const timer = setTimeout(() => load(1), search ? 350 : 0)
    return () => clearTimeout(timer)
  }, [search, classId, status]) // eslint-disable-line react-hooks/exhaustive-deps

  function openCreate() {
    setEditingId(null)
    setForm(emptyForm)
    setDialogOpen(true)
  }

  async function openEdit(id: string) {
    try {
      const s = await apiRequest<Record<string, string | null>>(`/api/v1/students/${id}`)
      setEditingId(id)
      setForm(studentFormOf(s))
      setDialogOpen(true)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t.common.errorGeneric)
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      if (editingId) {
        await apiRequest(`/api/v1/students/${editingId}`, {
          method: "PUT",
          body: JSON.stringify(buildStudentBody(form, true)),
        })
      } else {
        await apiRequest("/api/v1/students", { method: "POST", body: JSON.stringify(buildStudentBody(form)) })
      }
      toast.success(editingId ? t.students.studentSaved : t.students.studentSaved)
      setDialogOpen(false)
      load(meta.page)
    } catch (err) {
      // T2: the class is full — the server answers 409 CLASS_FULL with the
      // numbers. With classes:manage the screen asks once whether to fill
      // the seat over capacity; everybody else just reads the refusal.
      if (err instanceof ApiError && err.code === "CLASS_FULL" && classesManage) {
        const details = (err.details ?? {}) as { capacity?: number; taken?: number }
        confirm({
          title: t.admissions.classFull,
          description: `${t.admissions.capacityTaken}: ${details.capacity ?? "?"} / ${details.taken ?? "?"}`,
          confirmLabel: t.admissions.fillOverCapacity,
          onConfirm: async () => {
            setSaving(true)
            try {
              const body = buildStudentBody(form, !!editingId) as Record<string, unknown>
              body.overCapacity = true
              if (editingId) {
                await apiRequest(`/api/v1/students/${editingId}`, { method: "PUT", body: JSON.stringify(body) })
              } else {
                await apiRequest("/api/v1/students", { method: "POST", body: JSON.stringify(body) })
              }
              toast.success(t.students.studentSaved)
              setDialogOpen(false)
              load(meta.page)
            } catch (e2) {
              toast.error(e2 instanceof Error ? e2.message : t.common.errorGeneric)
            } finally {
              setSaving(false)
            }
          },
        })
        setSaving(false)
        return
      }
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  function remove(row: StudentRow) {
    confirm({
      description: t.students.deleteConfirm,
      onConfirm: async () => {
        const success = await deleteResource(`/api/v1/students/${row.id}`, t.students.studentDeleted, t.common.errorGeneric)
        if (success) load(meta.page)
      },
    })
  }

  return (
    <div>
      <PageHeader
        title={t.students.title}
        subtitle={t.students.subtitle}
        actions={
          <div className="flex items-center gap-2">
            <PromoteButton canPromote={can.update} canManageClasses={classesManage} />
            {can.create ? (
              <Button onClick={openCreate}>
                <Plus className="size-4" /> {t.students.add}
              </Button>
            ) : null}
          </div>
        }
      />

      <Card className="py-0">
        <CardContent className="py-0">
          <div className="flex flex-wrap items-center gap-2 border-b py-3">
            <Input
              placeholder={t.common.search}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-56"
            />
            <Select value={classId} onValueChange={setClassId}>
              <SelectTrigger className="w-44">
                <SelectValue placeholder={t.students.filterClass} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t.students.filterClass}</SelectItem>
                {classes.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {locale === "ar" ? c.nameAr : c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger className="w-40">
                <SelectValue placeholder={t.students.filterStatus} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t.students.filterStatus}</SelectItem>
                {["ACTIVE", "APPLICANT", "GRADUATED", "SUSPENDED", "WITHDRAWN"].map((s) => (
                  <SelectItem key={s} value={s}>
                    {t.students[`st${s.charAt(0)}${s.slice(1).toLowerCase()}` as keyof typeof t.students]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="text-muted-foreground ms-auto text-xs">
              {t.common.showing} {rows.length} {t.common.of} {meta.total}
            </div>
          </div>

          <DataTable<StudentRow>
            loading={loading}
            rows={rows}
            page={meta.page}
            pages={meta.pages}
            onPageChange={(p) => load(p)}
            empty={t.common.noResults}
            columns={[
              {
                key: "studentNo",
                header: t.students.studentNo,
                render: (r) => (
                  <span className="font-mono text-xs" dir="ltr">
                    {r.studentNo}
                  </span>
                ),
              },
              {
                key: "fullName",
                header: t.common.name,
                render: (r) => (
                  <Link href={`/admin/students/${r.id}`} className="hover:text-primary font-medium hover:underline">
                    {locale === "ar" && r.fullNameAr ? r.fullNameAr : r.fullName}
                  </Link>
                ),
              },
              {
                key: "className",
                header: t.students.classLabel,
                render: (r) => r.className ?? "—",
              },
              { key: "gender", header: t.students.gender, render: (r) => (r.gender === "MALE" ? t.students.male : t.students.female) },
              { key: "guardianPhone", header: t.common.phone, render: (r) => <span dir="ltr">{r.guardianPhone ?? "—"}</span> },
              {
                key: "status",
                header: t.common.status,
                render: (r) => {
                  const key = `st${r.status.charAt(0)}${r.status.slice(1).toLowerCase()}` as keyof typeof t.students
                  return <Badge variant={STATUS_VARIANT[r.status] ?? "secondary"}>{t.students[key]}</Badge>
                },
              },
              {
                key: "actions",
                header: t.common.actions,
                className: "w-28",
                render: (r) => (
                  <div className="flex gap-1">
                    <Button asChild variant="ghost" size="icon" className="size-7">
                      <Link href={`/admin/students/${r.id}`} aria-label={t.common.view}>
                        <Eye className="size-3.5" />
                      </Link>
                    </Button>
                    {can.update && (
                      <Button variant="ghost" size="icon" className="size-7" onClick={() => openEdit(r.id)} aria-label={t.common.edit}>
                        <Pencil className="size-3.5" />
                      </Button>
                    )}
                    {can.delete && (
                      <Button variant="ghost" size="icon" className="text-destructive size-7" onClick={() => remove(r)} aria-label={t.common.delete}>
                        <Trash2 className="size-3.5" />
                      </Button>
                    )}
                  </div>
                ),
              },
            ]}
          />
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{editingId ? t.students.edit : t.students.add}</DialogTitle>
          </DialogHeader>
          <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="fullName">{t.students.fullName}</Label>
              <Input id="fullName" required dir="ltr" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="fullNameAr">{t.students.fullNameAr}</Label>
              <Input
                id="fullNameAr"
                dir="rtl"
                // With parts, the full name is built from them.
                value={hasParts ? PARTS.map((k) => form[k].trim()).filter(Boolean).join(" ") : form.fullNameAr}
                disabled={hasParts}
                onChange={(e) => setForm({ ...form, fullNameAr: e.target.value })}
              />
              {hasParts ? (
                <p className="text-muted-foreground text-xs">{t.students.nameFromParts}</p>
              ) : proposal ? (
                <Button type="button" size="sm" variant="outline" onClick={() => setForm({ ...form, ...proposal })}>
                  {t.students.proposeParts}
                </Button>
              ) : null}
            </div>
            {/* T1: the Arabic name in parts. With any part, the first and the
                family name are needed. */}
            {PARTS.map((k) => (
              <div key={k} className="space-y-1.5">
                <Label htmlFor={k}>{t.students[k]}</Label>
                <Input id={k} dir="rtl" maxLength={60} required={hasParts && (k === "firstNameAr" || k === "familyNameAr")} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
              </div>
            ))}
            <div className="space-y-1.5">
              <Label htmlFor="gender">{t.students.gender}</Label>
              <Select value={form.gender} onValueChange={(v) => setForm({ ...form, gender: v })}>
                <SelectTrigger id="gender" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="MALE">{t.students.male}</SelectItem>
                  <SelectItem value="FEMALE">{t.students.female}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dob">{t.students.dob}</Label>
              <Input id="dob" type="date" required dir="ltr" value={form.dateOfBirth} onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nationality">{t.students.nationality}</Label>
              <Input id="nationality" value={form.nationality} onChange={(e) => setForm({ ...form, nationality: e.target.value })} />
            </div>
            {!editingId && (
              <div className="space-y-1.5">
                <Label htmlFor="blood">{t.students.bloodType}</Label>
                <Input id="blood" dir="ltr" maxLength={5} value={form.bloodType} onChange={(e) => setForm({ ...form, bloodType: e.target.value })} />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="class">{t.students.classLabel}</Label>
              <Select value={form.classRoomId || "none"} onValueChange={(v) => setForm({ ...form, classRoomId: v === "none" ? "" : v })}>
                <SelectTrigger id="class" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t.common.none}</SelectItem>
                  {classes.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {locale === "ar" ? c.nameAr : c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="status">{t.common.status}</Label>
              <Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v })}>
                <SelectTrigger id="status" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {["ACTIVE", "APPLICANT", "GRADUATED", "SUSPENDED", "WITHDRAWN"].map((s) => (
                    <SelectItem key={s} value={s}>
                      {t.students[`st${s.charAt(0)}${s.slice(1).toLowerCase()}` as keyof typeof t.students]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="address">{t.students.address}</Label>
              <Input id="address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
            </div>
            {!editingId && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="gname">{t.students.guardianName}</Label>
                  <Input id="gname" value={form.guardianName} onChange={(e) => setForm({ ...form, guardianName: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="gphone">{t.students.guardianPhone}</Label>
                  <Input id="gphone" dir="ltr" value={form.guardianPhone} onChange={(e) => setForm({ ...form, guardianPhone: e.target.value })} />
                </div>
              </>
            )}
            {!editingId && can.update && (
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="medical">{t.students.medical}</Label>
                <Textarea id="medical" rows={2} value={form.medicalNotes} onChange={(e) => setForm({ ...form, medicalNotes: e.target.value })} />
                <p className="text-muted-foreground text-xs">{t.students.medicalHint}</p>
              </div>
            )}
            <DialogFooter className="sm:col-span-2">
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                {t.common.cancel}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? t.common.saving : t.common.save}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {confirmDialog}
    </div>
  )
}
