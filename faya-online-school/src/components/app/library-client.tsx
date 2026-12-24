"use client"

import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import { BookMarked, BookOpen } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PageHeader } from "@/components/app/page-header"
import { useT, useLocale } from "@/components/app/locale-provider"
import { useConfirm } from "@/components/app/confirm"
import { apiRequest } from "@/components/app/api-client"
import { formatDate } from "@/lib/utils"

interface BookItem {
  id: string
  isbn: string | null
  title: string
  titleAr: string | null
  author: string | null
  category: string | null
  copiesTotal: number
  copiesAvailable: number
  loanCount: number
}

interface LoanItem {
  id: string
  book: { title: string; titleAr: string | null }
  student: { fullName: string; fullNameAr: string | null; studentNo: string } | null
  employeeName: string | null
  employeeNameAr: string | null
  borrowedAt: string
  dueAt: string
  returnedAt: string | null
  fine: number
  status: "ACTIVE" | "OVERDUE" | "RETURNED"
}

interface StudentOption {
  id: string
  studentNo: string
  fullName: string
  fullNameAr: string | null
}

interface StaffOption {
  id: string
  fullName: string
  fullNameAr: string | null
}

const MS_PER_DAY = 86_400_000

/** Bilingual name picker: Arabic variant in ar locale, else the primary name. */
function pick(locale: string, name: string, nameAr: string | null | undefined): string {
  return locale === "ar" && nameAr ? nameAr : name
}

function statusVariant(status: LoanItem["status"]): "info" | "destructive" | "secondary" {
  if (status === "ACTIVE") return "info"
  if (status === "OVERDUE") return "destructive"
  return "secondary"
}

/** Phase 7 admin: library catalog, borrowing, returns and overdue fines. */
export function LibraryClient({ canManage }: { canManage: boolean }) {
  const t = useT()
  const l = t.library

  return (
    <div className="space-y-6" data-testid="library-admin">
      <PageHeader title={l.title} subtitle={l.description} />
      <Tabs defaultValue="books">
        <TabsList className="flex-wrap">
          <TabsTrigger value="books"><BookOpen className="size-4" /> {l.tabBooks}</TabsTrigger>
          <TabsTrigger value="loans"><BookMarked className="size-4" /> {l.tabLoans}</TabsTrigger>
        </TabsList>

        <TabsContent value="books">
          <BooksTab canManage={canManage} />
        </TabsContent>

        <TabsContent value="loans">
          <LoansTab canManage={canManage} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------

function BooksTab({ canManage }: { canManage: boolean }) {
  const t = useT()
  const l = t.library
  const { locale } = useLocale()
  const confirm = useConfirm()
  const [items, setItems] = useState<BookItem[]>([])
  const [search, setSearch] = useState("")
  const [loading, setLoading] = useState(true)
  const [dialog, setDialog] = useState<{ mode: "create" | "edit"; book?: BookItem } | null>(null)
  const [form, setForm] = useState({ title: "", titleAr: "", author: "", isbn: "", category: "", copiesTotal: 1 })

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ pageSize: "100" })
      if (search.trim()) params.set("search", search.trim())
      const data = await apiRequest<{ items: BookItem[] }>(`/api/v1/library/books?${params.toString()}`)
      setItems(data.items)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [search])

  useEffect(() => {
    void load()
  }, [load])

  const openCreate = () => {
    setForm({ title: "", titleAr: "", author: "", isbn: "", category: "", copiesTotal: 1 })
    setDialog({ mode: "create" })
  }
  const openEdit = (b: BookItem) => {
    setForm({
      title: b.title,
      titleAr: b.titleAr ?? "",
      author: b.author ?? "",
      isbn: b.isbn ?? "",
      category: b.category ?? "",
      copiesTotal: b.copiesTotal,
    })
    setDialog({ mode: "edit", book: b })
  }

  const save = async () => {
    if (!dialog) return
    const payload = {
      title: form.title,
      titleAr: form.titleAr || undefined,
      author: form.author || undefined,
      isbn: form.isbn || undefined,
      category: form.category || undefined,
      copiesTotal: Math.max(1, Math.floor(form.copiesTotal) || 1),
    }
    try {
      if (dialog.mode === "create") {
        await apiRequest("/api/v1/library/books", { method: "POST", body: JSON.stringify(payload) })
      } else if (dialog.book) {
        await apiRequest(`/api/v1/library/books/${dialog.book.id}`, { method: "PATCH", body: JSON.stringify(payload) })
      }
      toast.success(l.saved)
      setDialog(null)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const remove = (b: BookItem) => {
    confirm.confirm({
      title: t.common.delete,
      description: pick(locale, b.title, b.titleAr),
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/library/books/${b.id}`, { method: "DELETE" })
          toast.success(t.common.deleted)
          await load()
        } catch (e) {
          toast.error((e as Error).message)
        }
      },
    })
  }

  return (
    <div className="space-y-4" data-testid="library-books">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="grid gap-1.5">
          <Label>{t.common.search}</Label>
          <Input value={search} onChange={(e) => setSearch(e.target.value)} className="w-56" />
        </div>
        {canManage && <Button onClick={openCreate}>+ {l.newBook}</Button>}
      </div>

      {loading ? (
        <p className="text-muted-foreground text-sm">{t.common.loading}</p>
      ) : items.length === 0 ? (
        <p className="text-muted-foreground text-sm">{l.noBooks}</p>
      ) : (
        <div className="space-y-2">
          {items.map((b) => (
            <Card key={b.id}>
              <CardContent className="flex flex-wrap items-start justify-between gap-2 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{pick(locale, b.title, b.titleAr)}</p>
                  {locale === "en" && b.titleAr ? <p className="text-muted-foreground text-sm" dir="rtl">{b.titleAr}</p> : null}
                  <p className="text-muted-foreground mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                    {b.author ? <span>{b.author}</span> : null}
                    {b.isbn ? <span dir="ltr">{b.isbn}</span> : null}
                    {b.category ? <span>{b.category}</span> : null}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={b.copiesAvailable > 0 ? "success" : "destructive"}>
                    {l.copiesAvailable} <span dir="ltr">{b.copiesAvailable}/{b.copiesTotal}</span>
                  </Badge>
                  {canManage && (
                    <>
                      <Button size="sm" variant="outline" onClick={() => openEdit(b)}>{t.common.edit}</Button>
                      <Button size="sm" variant="destructive" onClick={() => remove(b)}>{t.common.delete}</Button>
                    </>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={!!dialog} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{dialog?.mode === "create" ? l.newBook : l.editBook}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>{l.bookTitle}</Label>
              <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </div>
            <div className="grid gap-1.5">
              <Label>{l.bookTitleAr}</Label>
              <Input dir="rtl" value={form.titleAr} onChange={(e) => setForm({ ...form, titleAr: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>{l.author}</Label>
                <Input value={form.author} onChange={(e) => setForm({ ...form, author: e.target.value })} />
              </div>
              <div className="grid gap-1.5">
                <Label>{l.isbn}</Label>
                <Input dir="ltr" value={form.isbn} onChange={(e) => setForm({ ...form, isbn: e.target.value })} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>{l.category}</Label>
                <Input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
              </div>
              <div className="grid gap-1.5">
                <Label>{l.copies}</Label>
                <Input
                  type="number"
                  min={1}
                  dir="ltr"
                  value={form.copiesTotal}
                  onChange={(e) => setForm({ ...form, copiesTotal: Number(e.target.value) })}
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>{t.common.cancel}</Button>
            <Button onClick={save} disabled={!form.title}>{t.common.save}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {confirm.confirmDialog}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Loans
// ---------------------------------------------------------------------------

function LoansTab({ canManage }: { canManage: boolean }) {
  const t = useT()
  const l = t.library
  const { locale } = useLocale()
  const confirm = useConfirm()
  const [items, setItems] = useState<LoanItem[]>([])
  const [now] = useState(() => Date.now())
  const [statusFilter, setStatusFilter] = useState("all")
  const [loading, setLoading] = useState(true)
  const [borrowOpen, setBorrowOpen] = useState(false)
  const [books, setBooks] = useState<BookItem[]>([])
  const [students, setStudents] = useState<StudentOption[]>([])
  const [staff, setStaff] = useState<StaffOption[]>([])
  const [form, setForm] = useState({ bookId: "", borrowerType: "student", studentId: "", studentSearch: "", employeeId: "", dueAt: "" })

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ pageSize: "100" })
      if (statusFilter !== "all") params.set("status", statusFilter.toUpperCase())
      const data = await apiRequest<{ items: LoanItem[] }>(`/api/v1/library/loans?${params.toString()}`)
      setItems(data.items)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [statusFilter])

  useEffect(() => {
    void load()
  }, [load])

  const openBorrow = () => {
    setForm({
      bookId: "",
      borrowerType: "student",
      studentId: "",
      studentSearch: "",
      employeeId: "",
      dueAt: new Date(Date.now() + 14 * MS_PER_DAY).toISOString().slice(0, 10),
    })
    setBorrowOpen(true)
  }

  // Books with a free copy for the borrow dialog picker.
  useEffect(() => {
    if (!borrowOpen) return
    void (async () => {
      try {
        const data = await apiRequest<{ items: BookItem[] }>("/api/v1/library/books?pageSize=100")
        setBooks(data.items.filter((b) => b.copiesAvailable > 0))
      } catch (e) {
        toast.error((e as Error).message)
      }
    })()
  }, [borrowOpen])

  useEffect(() => {
    if (!borrowOpen || form.borrowerType !== "staff") return
    void (async () => {
      try {
        const data = await apiRequest<{ items: StaffOption[] }>("/api/v1/staff?pageSize=100")
        setStaff(data.items)
      } catch (e) {
        toast.error((e as Error).message)
      }
    })()
  }, [borrowOpen, form.borrowerType])

  useEffect(() => {
    if (!borrowOpen || form.borrowerType !== "student") return
    void (async () => {
      try {
        const params = new URLSearchParams({ pageSize: "100" })
        if (form.studentSearch.trim()) params.set("search", form.studentSearch.trim())
        const data = await apiRequest<{ items: StudentOption[] }>(`/api/v1/students?${params.toString()}`)
        setStudents(data.items)
      } catch (e) {
        toast.error((e as Error).message)
      }
    })()
  }, [borrowOpen, form.borrowerType, form.studentSearch])

  const borrow = async () => {
    const payload = {
      bookId: form.bookId,
      studentId: form.borrowerType === "student" ? form.studentId || undefined : undefined,
      employeeId: form.borrowerType === "staff" ? form.employeeId || undefined : undefined,
      dueAt: new Date(`${form.dueAt}T23:59:59`).toISOString(),
    }
    try {
      await apiRequest("/api/v1/library/loans", { method: "POST", body: JSON.stringify(payload) })
      toast.success(l.saved)
      setBorrowOpen(false)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const returnLoan = (loan: LoanItem) => {
    confirm.confirm({
      title: l.returnBook,
      description: pick(locale, loan.book.title, loan.book.titleAr),
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/library/loans/${loan.id}/return`, { method: "POST", body: JSON.stringify({}) })
          toast.success(l.saved)
          await load()
        } catch (e) {
          toast.error((e as Error).message)
        }
      },
    })
  }

  const borrowerName = (loan: LoanItem): string => {
    if (loan.student) {
      const no = loan.student.studentNo ? ` (${loan.student.studentNo})` : ""
      return pick(locale, loan.student.fullName, loan.student.fullNameAr) + no
    }
    if (loan.employeeName) return pick(locale, loan.employeeName, loan.employeeNameAr)
    return "—"
  }

  const statusLabel = (status: LoanItem["status"]): string => {
    if (status === "ACTIVE") return l.activeLoans
    if (status === "OVERDUE") return l.overdue
    return l.markReturned
  }

  const canBorrow = !!form.bookId && !!form.dueAt && (form.borrowerType === "student" ? !!form.studentId : !!form.employeeId)

  return (
    <div className="space-y-4" data-testid="library-loans">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="grid gap-1.5">
          <Label>{l.overdue}</Label>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t.common.all}</SelectItem>
              <SelectItem value="active">{l.activeLoans}</SelectItem>
              <SelectItem value="overdue">{l.overdue}</SelectItem>
              <SelectItem value="returned">{l.markReturned}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {canManage && <Button onClick={openBorrow}>+ {l.borrow}</Button>}
      </div>

      {loading ? (
        <p className="text-muted-foreground text-sm">{t.common.loading}</p>
      ) : items.length === 0 ? (
        <p className="text-muted-foreground text-sm">{l.noLoans}</p>
      ) : (
        <div className="space-y-2">
          {items.map((loan) => (
            <Card key={loan.id}>
              <CardContent className="flex flex-wrap items-start justify-between gap-2 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{pick(locale, loan.book.title, loan.book.titleAr)}</p>
                  <p className="text-muted-foreground mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                    <span>{l.borrower}: {borrowerName(loan)}</span>
                    <span>{l.borrowedAt}: {formatDate(loan.borrowedAt, locale)}</span>
                    <span>{l.dueAt}: {formatDate(loan.dueAt, locale)}</span>
                    {loan.fine > 0 && <span>{l.fine}: <span dir="ltr">{loan.fine}</span></span>}
                  </p>
                  {loan.status === "OVERDUE" && (
                    <p className="mt-1 text-destructive text-xs" dir="ltr">
                      {l.overdueDays.replace("{days}", String(Math.max(0, Math.floor((now - new Date(loan.dueAt).getTime()) / MS_PER_DAY))))}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={statusVariant(loan.status)}>{statusLabel(loan.status)}</Badge>
                  {canManage && loan.status !== "RETURNED" && (
                    <Button size="sm" variant="outline" onClick={() => returnLoan(loan)}>{l.returnBook}</Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={borrowOpen} onOpenChange={setBorrowOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{l.borrow}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>{l.bookTitle}</Label>
              <Select value={form.bookId || "none"} onValueChange={(v) => setForm({ ...form, bookId: v === "none" ? "" : v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">—</SelectItem>
                  {books.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {pick(locale, b.title, b.titleAr)} — <span dir="ltr">{b.copiesAvailable}/{b.copiesTotal}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant={form.borrowerType === "student" ? "default" : "outline"}
                onClick={() => setForm({ ...form, borrowerType: "student" })}
              >
                {l.studentBorrower}
              </Button>
              <Button
                type="button"
                variant={form.borrowerType === "staff" ? "default" : "outline"}
                onClick={() => setForm({ ...form, borrowerType: "staff" })}
              >
                {l.employeeBorrower}
              </Button>
            </div>
            {form.borrowerType === "student" ? (
              <>
                <div className="grid gap-1.5">
                  <Label>{t.common.search}</Label>
                  <Input
                    value={form.studentSearch}
                    onChange={(e) => setForm({ ...form, studentSearch: e.target.value, studentId: "" })}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label>{l.studentBorrower}</Label>
                  <Select value={form.studentId || "none"} onValueChange={(v) => setForm({ ...form, studentId: v === "none" ? "" : v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">—</SelectItem>
                      {students.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {pick(locale, s.fullName, s.fullNameAr)}{s.studentNo ? ` (${s.studentNo})` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </>
            ) : (
              <div className="grid gap-1.5">
                <Label>{l.employeeBorrower}</Label>
                <Select value={form.employeeId || "none"} onValueChange={(v) => setForm({ ...form, employeeId: v === "none" ? "" : v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">—</SelectItem>
                    {staff.map((s) => (
                      <SelectItem key={s.id} value={s.id}>{pick(locale, s.fullName, s.fullNameAr)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="grid gap-1.5">
              <Label>{l.dueAt}</Label>
              <Input type="date" dir="ltr" value={form.dueAt} onChange={(e) => setForm({ ...form, dueAt: e.target.value })} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBorrowOpen(false)}>{t.common.cancel}</Button>
            <Button onClick={borrow} disabled={!canBorrow}>{l.borrow}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {confirm.confirmDialog}
    </div>
  )
}
