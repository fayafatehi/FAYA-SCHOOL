"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { Plus, Pencil, Trash2, X } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { DataTable } from "@/components/app/data-table"
import { PageHeader } from "@/components/app/page-header"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { StaffAttendancePanel, LeaveRequestsPanel } from "@/components/app/staff-attendance-panels"
import { useT, useLocale } from "@/components/app/locale-provider"
import { useConfirm } from "@/components/app/confirm"
import { apiRequest } from "@/components/app/api-client"
import { InviteButton, type RoleOption } from "@/components/app/invite-button"

interface StaffRow {
  id: string
  employeeNo: string
  fullName: string
  fullNameAr: string | null
  position: string
  department: string | null
  isTeacher: boolean
  phone: string | null
  email: string | null
  status: string
  hasLogin: boolean
}

// S6.7: what the termination answers — the classes and lessons that still
// have this teacher (reported, never reassigned).
interface AffectedTeaching {
  homeroomClasses: { id: string; name: string; nameAr: string }[]
  classSubjects: { classRoomId: string; subjectId: string; classRoom: string; classRoomAr: string | null; subject: string; subjectAr: string | null; slots: { dayOfWeek: number; startTime: string; endTime: string }[] }[]
}

interface DepartmentOption {
  id: string
  name: string
  nameAr: string
}

const emptyForm = {
  fullName: "",
  fullNameAr: "",
  gender: "MALE",
  position: "Teacher",
  departmentId: "",
  qualification: "",
  specialization: "",
  hireDate: "",
  phone: "",
  email: "",
  isTeacher: true,
  status: "ACTIVE",
}

export function StaffClient({
  departments,
  can,
  canHr,
  inviteRoles,
}: {
  departments: DepartmentOption[]
  can: { create: boolean; update: boolean; delete: boolean }
  canHr: { read: boolean; manage: boolean }
  /** Roles for the logins of staff who do not teach, or null without the right to invite. */
  inviteRoles: RoleOption[] | null
}) {
  const t = useT()
  const { locale } = useLocale()
  const { confirm, confirmDialog } = useConfirm()

  const [rows, setRows] = useState<StaffRow[]>([])
  const [meta, setMeta] = useState({ page: 1, pages: 1, total: 0 })
  const [search, setSearch] = useState("")
  const [loading, setLoading] = useState(true)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)
  // S6.7: the classes and lessons that still hold the leaver, shown after the
  // form or the delete ends their employment.
  const [affectedTeaching, setAffectedTeaching] = useState<AffectedTeaching | null>(null)

  const load = useCallback(
    async (page = 1) => {
      setLoading(true)
      try {
        const params = new URLSearchParams({ page: String(page), pageSize: "12" })
        if (search) params.set("search", search)
        const data = await apiRequest<{ meta: typeof meta; items: StaffRow[] }>(`/api/v1/staff?${params}`)
        setRows(data.items)
        setMeta(data.meta)
      } catch (e) {
        toast.error(e instanceof Error ? e.message : t.common.errorGeneric)
      } finally {
        setLoading(false)
      }
    },
    [search, t]
  )

  useEffect(() => {
    const timer = setTimeout(() => load(1), search ? 350 : 0)
    return () => clearTimeout(timer)
  }, [search]) // eslint-disable-line react-hooks/exhaustive-deps

  async function openEdit(id: string) {
    try {
      const s = await apiRequest<Record<string, string | boolean | null>>(`/api/v1/staff/${id}`)
      setEditingId(id)
      setForm({
        fullName: (s.fullName as string) ?? "",
        fullNameAr: (s.fullNameAr as string) ?? "",
        gender: (s.gender as string) ?? "",
        position: (s.position as string) ?? "",
        departmentId: (s.departmentId as string) ?? "",
        qualification: (s.qualification as string) ?? "",
        specialization: (s.specialization as string) ?? "",
        hireDate: s.hireDate ? String(s.hireDate).slice(0, 10) : "",
        phone: (s.phone as string) ?? "",
        email: (s.email as string) ?? "",
        isTeacher: Boolean(s.isTeacher),
        status: (s.status as string) ?? "ACTIVE",
      })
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
        const res = await apiRequest<{ affectedTeaching?: AffectedTeaching }>(`/api/v1/staff/${editingId}`, { method: "PUT", body: JSON.stringify(form) })
        if (res?.affectedTeaching) setAffectedTeaching(res.affectedTeaching)
      } else {
        await apiRequest("/api/v1/staff", { method: "POST", body: JSON.stringify(form) })
      }
      toast.success(t.staff.saved)
      setDialogOpen(false)
      load(meta.page)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  function remove(row: StaffRow) {
    confirm({
      description: t.staff.deleteConfirm,
      onConfirm: async () => {
        try {
          // S6.7: the delete answers with the classes and lessons that still
          // hold the teacher — the screen shows them instead of hiding it.
          const res = await apiRequest<{ affectedTeaching?: AffectedTeaching }>(`/api/v1/staff/${row.id}`, { method: "DELETE" })
          if (res?.affectedTeaching) setAffectedTeaching(res.affectedTeaching)
          toast.success(t.common.deleted)
        } catch (err) {
          toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
        }
        load(meta.page)
      },
    })
  }

  return (
    <div>
      <PageHeader
        title={t.staff.title}
        subtitle={t.staff.subtitle}
        actions={
          can.create ? (
            <Button
              onClick={() => {
                setEditingId(null)
                setForm(emptyForm)
                setDialogOpen(true)
              }}
            >
              <Plus className="size-4" /> {t.staff.add}
            </Button>
          ) : null
        }
      />

      <Tabs defaultValue="directory">
        <TabsList className="mb-4 flex-wrap">
          <TabsTrigger value="directory">{t.staff.title}</TabsTrigger>
          {canHr.read && <TabsTrigger value="attendance">{t.staffAttendance.title}</TabsTrigger>}
          {canHr.read && <TabsTrigger value="leave">{t.staffAttendance.leaveRequests}</TabsTrigger>}
        </TabsList>

        <TabsContent value="directory">
      <Card className="py-0">
        <CardContent className="py-0">
          <div className="flex flex-wrap items-center gap-2 border-b py-3">
            <Input placeholder={t.common.search} value={search} onChange={(e) => setSearch(e.target.value)} className="w-56" />
            <div className="text-muted-foreground ms-auto text-xs">
              {t.common.showing} {rows.length} {t.common.of} {meta.total}
            </div>
          </div>

          <DataTable<StaffRow>
            loading={loading}
            rows={rows}
            page={meta.page}
            pages={meta.pages}
            onPageChange={(p) => load(p)}
            empty={t.common.noResults}
            columns={[
              { key: "employeeNo", header: t.staff.employeeNo, render: (r) => <span className="font-mono text-xs" dir="ltr">{r.employeeNo}</span> },
              {
                key: "fullName",
                header: t.common.name,
                render: (r) => (
                  <div className="flex items-center gap-2">
                    {locale === "ar" && r.fullNameAr ? r.fullNameAr : r.fullName}
                    {r.isTeacher && <Badge variant="info">{t.staff.isTeacher}</Badge>}
                  </div>
                ),
              },
              { key: "position", header: t.staff.position },
              { key: "department", header: t.staff.department, render: (r) => r.department ?? "—" },
              { key: "phone", header: t.common.phone, render: (r) => <span dir="ltr">{r.phone ?? "—"}</span> },
              {
                key: "status",
                header: t.common.status,
                render: (r) => {
                  const key = `st${r.status.charAt(0)}${r.status.slice(1).toLowerCase()}` as keyof typeof t.staff
                  return (
                    <Badge variant={r.status === "ACTIVE" ? "success" : r.status === "ON_LEAVE" ? "warning" : "destructive"}>
                      {t.staff[key]}
                    </Badge>
                  )
                },
              },
              {
                key: "actions",
                header: t.common.actions,
                className: "w-28",
                render: (r) => (
                  <div className="flex gap-1">
                    {inviteRoles && !r.hasLogin && r.status !== "TERMINATED" && (r.isTeacher || inviteRoles.length > 0) && (
                      <InviteButton kind="EMPLOYEE" recordId={r.id} name={locale === "ar" && r.fullNameAr ? r.fullNameAr : r.fullName} roles={r.isTeacher ? undefined : inviteRoles} iconOnly />
                    )}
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
        </TabsContent>

        {canHr.read && (
          <TabsContent value="attendance">
            <StaffAttendancePanel canManage={canHr.manage} />
          </TabsContent>
        )}

        {canHr.read && (
          <TabsContent value="leave">
            <LeaveRequestsPanel />
          </TabsContent>
        )}
      </Tabs>

      {/* S6.7: what still holds the leaver, after the form or the delete ends
          their employment. The server answers with it; the screen shows it
          with a link to the timetable where a new teacher is assigned. */}
      {affectedTeaching && (
        <Card className="border-destructive/40">
          <CardContent className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-medium">{t.staff.affectedTitle}</p>
                <p className="text-muted-foreground mt-0.5 text-xs">{t.staff.affectedHint}</p>
              </div>
              <Button variant="ghost" size="icon" className="size-7" aria-label={t.common.close} onClick={() => setAffectedTeaching(null)}>
                <X className="size-4" />
              </Button>
            </div>
            {affectedTeaching.homeroomClasses.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {affectedTeaching.homeroomClasses.map((c) => (
                  <Badge key={c.id} variant="warning">
                    {locale === "ar" && c.nameAr ? c.nameAr : c.name}
                  </Badge>
                ))}
              </div>
            )}
            <div className="space-y-2">
              {affectedTeaching.classSubjects.map((cs) => (
                <div key={`${cs.classRoomId}-${cs.subjectId}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm">
                  <div>
                    <span className="font-medium">
                      {locale === "ar" && cs.classRoomAr ? cs.classRoomAr : cs.classRoom} — {locale === "ar" && cs.subjectAr ? cs.subjectAr : cs.subject}
                    </span>
                    <div className="text-muted-foreground text-xs" dir="ltr">
                      {cs.slots.map((s) => `${s.startTime}–${s.endTime}`).join(" · ") || "—"}
                    </div>
                  </div>
                </div>
              ))}
              {affectedTeaching.homeroomClasses.length === 0 && affectedTeaching.classSubjects.length === 0 && (
                <p className="text-muted-foreground text-sm">{t.common.noResults}</p>
              )}
            </div>
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/timetable">
                {t.staff.viewTimetable}
              </Link>
            </Button>
          </CardContent>
        </Card>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{editingId ? t.staff.edit : t.staff.add}</DialogTitle>
          </DialogHeader>
          <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>{t.common.name}</Label>
              <Input required dir="ltr" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>{t.users.fullNameAr}</Label>
              <Input dir="rtl" value={form.fullNameAr} onChange={(e) => setForm({ ...form, fullNameAr: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>{t.staff.position}</Label>
              <Input required dir="ltr" value={form.position} onChange={(e) => setForm({ ...form, position: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>{t.staff.department}</Label>
              <Select value={form.departmentId || "none"} onValueChange={(v) => setForm({ ...form, departmentId: v === "none" ? "" : v })}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t.common.none}</SelectItem>
                  {departments.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {locale === "ar" ? d.nameAr : d.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>{t.staff.qualification}</Label>
              <Input value={form.qualification} onChange={(e) => setForm({ ...form, qualification: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>{t.staff.specialization}</Label>
              <Input value={form.specialization} onChange={(e) => setForm({ ...form, specialization: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>{t.staff.hireDate}</Label>
              <Input required type="date" dir="ltr" value={form.hireDate} onChange={(e) => setForm({ ...form, hireDate: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>{t.common.phone}</Label>
              <Input dir="ltr" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </div>
            <div className="flex items-center justify-between rounded-lg border px-3 py-2.5 sm:col-span-2">
              <Label htmlFor="isTeacher">{t.staff.isTeacher}</Label>
              <Switch id="isTeacher" checked={form.isTeacher} onCheckedChange={(v) => setForm({ ...form, isTeacher: v })} />
            </div>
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
