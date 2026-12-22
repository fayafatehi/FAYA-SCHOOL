"use client"

import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
} from "recharts"
import { useLocale } from "@/components/app/locale-provider"

const tooltipStyle = {
  borderRadius: 10,
  border: "1px solid hsl(var(--border))",
  background: "hsl(var(--card))",
  color: "hsl(var(--foreground))",
  fontSize: 12,
  direction: "ltr" as const,
}

export function AttendanceTrendChart({ data }: { data: { day: string; rate: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -18 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
        <XAxis dataKey="day" tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" />
        <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" />
        <Tooltip contentStyle={tooltipStyle} formatter={(v) => [`${v}%`]} />
        <Line type="monotone" dataKey="rate" stroke="#0B4F4A" strokeWidth={2.5} dot={{ r: 3, fill: "#F2AE1C", strokeWidth: 0 }} activeDot={{ r: 5 }} />
      </LineChart>
    </ResponsiveContainer>
  )
}

export function StudentsByGradeChart({ data }: { data: { grade: string; students: number }[] }) {
  const { locale } = useLocale()
  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -22 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
        <XAxis dataKey="grade" tick={{ fontSize: 10 }} stroke="hsl(var(--muted-foreground))" />
        <YAxis tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" allowDecimals={false} />
        <Tooltip contentStyle={tooltipStyle} />
        <Bar dataKey="students" fill="#0B4F4A" radius={[6, 6, 0, 0]} maxBarSize={34} name={locale === "ar" ? "الطلاب" : "Students"} />
      </BarChart>
    </ResponsiveContainer>
  )
}

export function FinanceDonutChart({ collected, outstanding }: { collected: number; outstanding: number }) {
  const { locale } = useLocale()
  const collectedLabel = locale === "ar" ? "المحصل" : "collected"
  const data = [
    { name: "collected", value: Math.max(0, collected) },
    { name: "outstanding", value: Math.max(0, outstanding) },
  ]
  const COLORS = ["#0B4F4A", "#F2AE1C"]
  const total = collected + outstanding
  const pct = total > 0 ? Math.round((collected / total) * 100) : 0

  return (
    <div className="relative">
      <ResponsiveContainer width="100%" height={220}>
        <PieChart>
          <Pie data={data} dataKey="value" innerRadius={62} outerRadius={86} paddingAngle={3} strokeWidth={0}>
            {data.map((_, i) => (
              <Cell key={i} fill={COLORS[i]} />
            ))}
          </Pie>
          <Tooltip contentStyle={tooltipStyle} />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-display text-2xl font-bold">{pct}%</span>
        <span className="text-muted-foreground text-[11px]">{collectedLabel}</span>
      </div>
    </div>
  )
}
