"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { CheckCircle2, Clock, XCircle, Loader2, House } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { useT } from "@/components/app/locale-provider"
import { apiRequest, ApiError } from "@/components/app/api-client"

type Phase = "verifying" | "success" | "error"

interface CheckinResult {
  status: "PRESENT" | "LATE"
  checkInAt: string
  minutesLate: number | null
}

export function CheckinClient({ token }: { token: string }) {
  const t = useT()
  const c = t.checkin
  const [phase, setPhase] = useState<Phase>("verifying")
  const [result, setResult] = useState<CheckinResult | null>(null)
  const [errorMsg, setErrorMsg] = useState<string>(c.errorOther)

  const checkin = useCallback(async () => {
    setPhase("verifying")
    try {
      const res = await apiRequest<CheckinResult>("/api/v1/attendance/checkin", {
        method: "POST",
        body: JSON.stringify({ token }),
      })
      setResult(res)
      setPhase("success")
    } catch (err) {
      if (err instanceof ApiError && err.code === "INVALID_TOKEN") setErrorMsg(c.errorToken)
      else setErrorMsg(err instanceof Error ? err.message : c.errorOther)
      setPhase("error")
    }
  }, [token, c.errorToken, c.errorOther])

  useEffect(() => {
    checkin()
  }, [checkin])

  return (
    <Card className="mx-auto w-full max-w-md">
      <CardContent className="flex flex-col items-center gap-4 py-10 text-center">
        <h1 className="font-display text-xl font-bold">{c.title}</h1>
        <p className="text-muted-foreground text-sm">{c.subtitle}</p>

        {phase === "verifying" && (
          <div className="text-muted-foreground flex flex-col items-center gap-3 py-6">
            <Loader2 className="size-10 animate-spin" />
            <span className="text-sm">{c.verifying}</span>
          </div>
        )}

        {phase === "success" && result && (
          <div className="flex flex-col items-center gap-3 py-2">
            <span
              className={`flex size-16 items-center justify-center rounded-full ${
                result.status === "LATE" ? "bg-amber-500/10 text-amber-600" : "bg-emerald-600/10 text-emerald-600"
              }`}
            >
              {result.status === "LATE" ? <Clock className="size-8" /> : <CheckCircle2 className="size-8" />}
            </span>
            <p className={`text-lg font-bold ${result.status === "LATE" ? "text-amber-600" : "text-emerald-600"}`}>
              {result.status === "LATE" ? c.successLate : c.successPresent}
            </p>
            {result.status === "LATE" && result.minutesLate != null && (
              <p className="text-muted-foreground text-sm">
                {c.minutesLate}: <span className="text-foreground font-semibold">{result.minutesLate}</span>
              </p>
            )}
            <Button asChild variant="outline" className="mt-3">
              <Link href="/portal">
                <House className="size-4" /> {c.goPortal}
              </Link>
            </Button>
          </div>
        )}

        {phase === "error" && (
          <div className="flex flex-col items-center gap-3 py-2">
            <span className="flex size-16 items-center justify-center rounded-full bg-destructive/10 text-destructive">
              <XCircle className="size-8" />
            </span>
            <p className="text-destructive max-w-xs text-sm font-medium">{errorMsg}</p>
            <div className="mt-3 flex gap-2">
              <Button variant="outline" onClick={checkin}>
                {c.again}
              </Button>
              <Button asChild>
                <Link href="/portal">{c.goPortal}</Link>
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
