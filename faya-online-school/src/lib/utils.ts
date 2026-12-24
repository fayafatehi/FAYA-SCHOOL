import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatDate(date: Date | string | null | undefined, locale = "en") {
  if (!date) return "—"
  const d = typeof date === "string" ? new Date(date) : date
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-AE" : "en-GB", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(d)
}

export function formatDateTime(date: Date | string | null | undefined, locale = "en") {
  if (!date) return "—"
  const d = typeof date === "string" ? new Date(date) : date
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-AE" : "en-GB", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d)
}

export function formatMoney(amount: number | null | undefined, locale = "en") {
  const n = typeof amount === "number" ? amount : 0
  return new Intl.NumberFormat(locale === "ar" ? "ar-AE" : "en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(n)
}

export function toDateString(d: Date) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${y}-${m}-${day}`
}

/** Fills {name} style gaps in a dictionary text. */
export function interpolate(text: string, values: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (gap, key: string) => values[key] ?? gap)
}
