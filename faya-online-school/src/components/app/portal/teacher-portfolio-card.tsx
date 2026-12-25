"use client"

import { useCallback, useEffect, useState } from "react"
import { FolderOpen } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import { useT, useLocale } from "@/components/app/locale-provider"
import { apiRequest } from "@/components/app/api-client"
import { bi, type TeacherSummary } from "@/components/app/portal/teacher-shared"
import { postForm } from "@/components/app/portal/student-shared"

// C5 — the teacher's portfolio surface: for the students of their OWN classes
// they read the shelf, add work (with an optional file) and comment on items.
// Changes and deletes are limited to items they added themselves (the API
// enforces it; the buttons follow canModify).

interface PortfolioRow {
  id: string
  kind: string
  title: string
  titleAr: string | null
  description: string | null
  descriptionAr: string | null
  fileName: string | null
  hasFile: boolean
  canModify: boolean
  date: string
  createdByName: string
  createdByNameAr: string | null
  comments: { id: string; body: string; createdAt: string; authorName: string; authorNameAr: string | null }[]
}

export function TeacherPortfolioCard({ summary }: { summary: TeacherSummary }) {
  const t = useT()
  const a = t.adminAchievements
  const { locale } = useLocale()
  const classes = summary.classes

  const [classId, setClassId] = useState(classes[0]?.id ?? "none")
  const [students, setStudents] = useState<{ id: string; fullName: string; fullNameAr: string | null; studentNo: string }[]>([])
  const [studentId, setStudentId] = useState("none")
  const [items, setItems] = useState<PortfolioRow[]>([])
  const [title, setTitle] = useState("")
  const [note, setNote] = useState("")
  const [file, setFile] = useState<File | null>(null)
  const [comment, setComment] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (classId === "none") {
      setStudents([])
      return
    }
    apiRequest<{ items: { id: string; fullName: string; fullNameAr: string | null; studentNo: string }[] }>(`/api/v1/students?classRoomId=${classId}&pageSize=200`)
      .then((d) => setStudents(d.items))
      .catch((err) => toast.error(err instanceof Error ? err.message : t.common.errorGeneric))
  }, [classId, t.common.errorGeneric])

  const loadItems = useCallback(async () => {
    setItems([])
    if (studentId === "none") return
    try {
      const d = await apiRequest<{ items: PortfolioRow[] }>(`/api/v1/students/${studentId}/portfolio`)
      setItems(d.items)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    }
  }, [studentId, t.common.errorGeneric])

  useEffect(() => {
    loadItems()
  }, [loadItems])

  async function addItem() {
    if (studentId === "none" || !title.trim()) return
    setBusy(true)
    try {
      const form = new FormData()
      form.set("kind", "OTHER")
      form.set("title", title.trim())
      if (note.trim()) form.set("description", note.trim())
      form.set("date", new Date().toISOString().slice(0, 10))
      if (file && file.size > 0) form.set("file", file)
      // apiRequest forces a JSON content-type — multipart goes through postForm.
      await postForm(`/api/v1/students/${studentId}/portfolio`, form)
      toast.success(t.common.saved)
      setTitle("")
      setNote("")
      setFile(null)
      loadItems()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setBusy(false)
    }
  }

  async function sendComment(itemId: string) {
    const body = (comment[itemId] ?? "").trim()
    if (!body) return
    setBusy(true)
    try {
      await apiRequest(`/api/v1/students/${studentId}/portfolio/${itemId}/comments`, { method: "POST", body: JSON.stringify({ body }) })
      toast.success(t.common.saved)
      setComment((c) => ({ ...c, [itemId]: "" }))
      loadItems()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setBusy(false)
    }
  }

  async function removeItem(itemId: string) {
    setBusy(true)
    try {
      await apiRequest(`/api/v1/students/${studentId}/portfolio/${itemId}`, { method: "DELETE" })
      toast.success(t.common.saved)
      loadItems()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card data-testid="teacher-portfolio-card">
      <CardContent className="pt-6">
        <div className="mb-3 flex items-center gap-2">
          <FolderOpen className="text-primary size-4" />
          <h3 className="text-sm font-semibold">{a.teacherPortfolioTitle}</h3>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label>{t.attendance.classLabel}</Label>
            <Select value={classId} onValueChange={setClassId}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {classes.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {bi(c.name, c.nameAr, locale)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>{a.student}</Label>
            <Select value={studentId} onValueChange={setStudentId}>
              <SelectTrigger>
                <SelectValue placeholder={t.common.select} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">—</SelectItem>
                {students.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {bi(s.fullName, s.fullNameAr, locale)} · {s.studentNo}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {studentId !== "none" && (
          <div className="mt-4 space-y-3">
            <div className="space-y-2 rounded-lg border p-3">
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="tp-title">{a.itemTitle}</Label>
                  <Input id="tp-title" value={title} onChange={(e) => setTitle(e.target.value)} data-testid="teacher-portfolio-title" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="tp-file">{a.file}</Label>
                  <Input id="tp-file" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.txt" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="tp-note">{a.note}</Label>
                <Textarea rows={2} id="tp-note" value={note} onChange={(e) => setNote(e.target.value)} />
              </div>
              <Button onClick={addItem} disabled={busy || !title.trim()} data-testid="teacher-portfolio-add">
                {a.add}
              </Button>
            </div>

            {items.length === 0 ? (
              <p className="text-muted-foreground text-sm">{t.achievements.portfolioEmpty}</p>
            ) : (
              <div className="space-y-3" data-testid="teacher-portfolio-items">
                {items.map((item) => (
                  <div key={item.id} className="border-b pb-3 last:border-0 last:pb-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className="text-xs font-normal">
                        {(t.achievements.kindLabels as Record<string, string>)[item.kind] ?? item.kind}
                      </Badge>
                      <span className="text-sm font-medium">{bi(item.title, item.titleAr, locale)}</span>
                      <span className="text-muted-foreground text-xs" dir="ltr">{item.date.slice(0, 10)}</span>
                      {item.hasFile && (
                        <a className="text-primary text-xs underline underline-offset-2" href={`/api/v1/students/${studentId}/portfolio/${item.id}/file`} target="_blank" rel="noreferrer">
                          {item.fileName}
                        </a>
                      )}
                      {item.canModify && (
                        <Button variant="ghost" size="sm" className="text-destructive ms-auto" disabled={busy} onClick={() => removeItem(item.id)}>
                          {t.common.delete}
                        </Button>
                      )}
                    </div>
                    {bi(item.description ?? "", item.descriptionAr, locale) && (
                      <p className="text-muted-foreground mt-1 text-sm">{bi(item.description ?? "", item.descriptionAr, locale)}</p>
                    )}
                    {item.comments.length > 0 && (
                      <ul className="text-muted-foreground mt-1 space-y-0.5 text-xs">
                        {item.comments.map((c) => (
                          <li key={c.id}>
                            {bi(c.authorName, c.authorNameAr, locale)}: {c.body}
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="mt-1.5 flex items-center gap-2">
                      <Input
                        value={comment[item.id] ?? ""}
                        onChange={(e) => setComment((c) => ({ ...c, [item.id]: e.target.value }))}
                        placeholder={a.commentPlaceholder}
                        className="h-8 text-xs"
                        data-testid={`teacher-portfolio-comment-${item.id}`}
                      />
                      <Button variant="outline" size="sm" disabled={busy || !(comment[item.id] ?? "").trim()} onClick={() => sendComment(item.id)}>
                        {a.commentSend}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
