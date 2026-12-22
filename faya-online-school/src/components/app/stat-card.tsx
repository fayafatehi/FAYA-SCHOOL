"use client"

import { type LucideIcon } from "lucide-react"

import { Card, CardContent } from "@/components/ui/card"
import { cn } from "@/lib/utils"

export function StatCard({
  label,
  value,
  icon: Icon,
  hint,
  tone = "default",
}: {
  label: string
  value: string | number
  icon: LucideIcon
  hint?: string
  tone?: "default" | "saffron" | "danger"
}) {
  return (
    <Card className="py-4">
      <CardContent className="flex items-center gap-4 px-4">
        <div
          className={cn(
            "flex size-11 shrink-0 items-center justify-center rounded-lg",
            tone === "default" && "bg-primary/10 text-primary",
            tone === "saffron" && "bg-[#F2AE1C]/15 text-[#B97F0E] dark:text-[#F2AE1C]",
            tone === "danger" && "bg-destructive/10 text-destructive"
          )}
        >
          <Icon className="size-5" />
        </div>
        <div className="min-w-0">
          <div className="text-muted-foreground truncate text-xs font-medium">{label}</div>
          <div className="font-display text-xl font-bold tracking-tight">{value}</div>
          {hint && <div className="text-muted-foreground truncate text-[11px]">{hint}</div>}
        </div>
      </CardContent>
    </Card>
  )
}
