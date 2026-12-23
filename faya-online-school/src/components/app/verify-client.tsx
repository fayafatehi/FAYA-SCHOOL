"use client"

import { useEffect, useState } from "react"
import { CheckCircle2, FileWarning, Loader2 } from "lucide-react"

import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { useT, useLocale } from "@/components/app/locale-provider"
import { apiRequest } from "@/components/app/api-client"
import { formatDateTime, formatMoney } from "@/lib/utils"

interface ReceiptDoc {
  receiptNo: string
  amount: number
  paidAt: string
  studentName: string
  studentNameAr?: string | null
  invoiceNo: string
}

interface ReportDoc {
  studentName: string
  studentNameAr?: string | null
  term: string
  termAr?: string | null
  gpa: number | null
  issuedAt: string | null
}

type VerifyResult =
  | { kind: "RECEIPT"; doc: ReceiptDoc }
  | { kind: "REPORT"; doc: ReportDoc }

/** Public verdict card for a scanned document code: authentic (green) or not valid (red). */
export function VerifyClient({ code, schoolName }: { code: string; schoolName: string }) {
  const t = useT()
  const d = t.printDocs
  const { locale } = useLocale()
  const [loading, setLoading] = useState(true)
  const [result, setResult] = useState<VerifyResult | null>(null)
  const [invalid, setInvalid] = useState(false)
  const [checkedAt, setCheckedAt] = useState("")

  useEffect(() => {
    let alive = true
    setLoading(true)
    setInvalid(false)
    apiRequest<VerifyResult>(`/api/v1/verify/${encodeURIComponent(code)}`)
      .then((data) => {
        if (!alive) return
        setResult(data)
        setCheckedAt(formatDateTime(new Date().toISOString(), locale))
      })
      .catch(() => {
        if (!alive) return
        setInvalid(true)
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [code, locale])

  const doc = result?.doc as ReceiptDoc & ReportDoc | undefined

  const rows: { label: string; value: React.ReactNode }[] = []
  if (result?.kind === "RECEIPT" && doc) {
    rows.push({ label: d.verifyNo, value: <span dir="ltr">{doc.receiptNo}</span> })
    rows.push({ label: d.verifyStudent, value: locale === "ar" && doc.studentNameAr ? doc.studentNameAr : doc.studentName })
    rows.push({ label: d.verifyAmount, value: <span dir="ltr">{formatMoney(doc.amount, locale)}</span> })
    rows.push({ label: d.verifyDoc, value: <span dir="ltr">{doc.invoiceNo}</span> })
    rows.push({ label: d.verifyIssued, value: <span dir="ltr">{formatDateTime(doc.paidAt, locale)}</span> })
  } else if (result?.kind === "REPORT" && doc) {
    rows.push({ label: d.verifyStudent, value: locale === "ar" && doc.studentNameAr ? doc.studentNameAr : doc.studentName })
    rows.push({ label: d.verifyTerm, value: locale === "ar" && doc.termAr ? doc.termAr : doc.term })
    rows.push({
      label: locale === "ar" ? "المعدل التراكمي" : "GPA",
      value: doc.gpa !== null ? <span dir="ltr">{doc.gpa.toFixed(2)}</span> : "—",
    })
    rows.push({ label: d.verifyIssued, value: <span dir="ltr">{doc.issuedAt ? formatDateTime(doc.issuedAt, locale) : "—"}</span> })
  }

  return (
    <div className="w-full max-w-md" data-testid="verify-page">
      <Card className="overflow-hidden">
        <CardContent className="p-0">
          <div className="bg-muted/50 border-b px-6 py-4 text-center">
            <h1 className="font-display text-lg font-bold">{d.verifyTitle}</h1>
            <p className="text-muted-foreground text-xs">{schoolName}</p>
          </div>

          <div className="px-6 py-6">
            {loading ? (
              <div className="flex flex-col items-center gap-3 py-8 text-center">
                <Loader2 className="text-muted-foreground size-8 animate-spin" />
                <p className="text-muted-foreground text-sm">{t.common.loading}</p>
              </div>
            ) : invalid || !result ? (
              <div className="flex flex-col items-center gap-3 py-8 text-center">
                <span className="flex size-14 items-center justify-center rounded-full bg-red-500/10 text-red-600">
                  <FileWarning className="size-7" />
                </span>
                <Badge variant="destructive">{d.verifyBad}</Badge>
                <p className="text-muted-foreground font-mono text-xs break-all" dir="ltr">
                  {code}
                </p>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-4 text-center">
                <span className="flex size-14 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600">
                  <CheckCircle2 className="size-7" />
                </span>
                <div className="space-y-1">
                  <Badge variant="success">{d.verifyOk}</Badge>
                  <div className="mt-2">
                    <Badge variant={result.kind === "RECEIPT" ? "info" : "secondary"}>
                      {result.kind === "RECEIPT" ? d.verifyKindReceipt : d.verifyKindReport}
                    </Badge>
                  </div>
                </div>
                <dl className="mt-2 w-full divide-y text-start text-sm">
                  {rows.map((r) => (
                    <div key={r.label} className="flex items-center justify-between gap-3 py-2.5">
                      <dt className="text-muted-foreground shrink-0">{r.label}</dt>
                      <dd className="min-w-0 truncate font-semibold">{r.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
          </div>

          <div className="text-muted-foreground border-t px-6 py-3 text-center text-[11px]">{checkedAt}</div>
        </CardContent>
      </Card>
    </div>
  )
}
