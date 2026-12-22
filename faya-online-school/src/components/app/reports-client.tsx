"use client"

import { FileDown, Users, ClipboardCheck, Wallet, BriefcaseBusiness } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { PageHeader } from "@/components/app/page-header"
import { useT } from "@/components/app/locale-provider"

const REPORTS = [
  { href: "/api/v1/reports/students", icon: Users, titleKey: "studentsCard", descKey: "studentsDesc" },
  { href: "/api/v1/reports/attendance", icon: ClipboardCheck, titleKey: "attendanceCard", descKey: "attendanceDesc" },
  { href: "/api/v1/reports/finance", icon: Wallet, titleKey: "financeCard", descKey: "financeDesc" },
  { href: "/api/v1/reports/staff", icon: BriefcaseBusiness, titleKey: "staffCard", descKey: "staffDesc" },
] as const

export function ReportsClient() {
  const t = useT()
  const r = t.reports

  return (
    <div>
      <PageHeader title={r.title} subtitle={r.subtitle} />
      <div className="grid gap-4 md:grid-cols-2">
        {REPORTS.map((rep) => {
          const Icon = rep.icon
          return (
            <Card key={rep.href}>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <span className="bg-primary/10 text-primary flex size-9 items-center justify-center rounded-lg">
                    <Icon className="size-4" />
                  </span>
                  {r[rep.titleKey]}
                </CardTitle>
                <CardDescription>{r[rep.descKey]}</CardDescription>
              </CardHeader>
              <CardContent>
                <Button asChild variant="outline">
                  <a href={rep.href} download>
                    <FileDown className="size-4" /> {r.download}
                  </a>
                </Button>
              </CardContent>
            </Card>
          )
        })}
      </div>
    </div>
  )
}
