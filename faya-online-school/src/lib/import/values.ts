// T3: cell values. Dates in three shapes (always DAY first), Arabic digits,
// gender words in both languages, phones that Excel destroyed, and amounts
// with at most two decimals. A value that cannot be read throws a CellFault
// with the code of its sentence (texts.ts).
import { round2 } from "@/lib/finance-extras"
import { foldName } from "@/lib/name-search"
import { importText, type NoteCode, type NoteParams } from "./texts"

const AR_DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/g
export function foldDigits(v: string): string {
  return v.replace(AR_DIGITS, (d) => String(d.charCodeAt(0) & 0x0f))
}

export class CellFault extends Error {
  constructor(readonly code: NoteCode, readonly params: NoteParams = {}) {
    super(importText(code, params))
  }
}

export interface DateValue {
  date: Date
  year: number
  month: number
  day: number
}

/**
 * Dates as 2013-04-05, 05/04/2013 or 5-4-2013 — ALWAYS day first for the
 * slash/dash shapes; ISO carries the month itself. 30 February is a fault,
 * never 2 March. Arabic digits are fine.
 */
export function parseDateValue(raw: string): DateValue {
  const v = foldDigits(String(raw ?? "").trim())
  if (!v) throw new CellFault("DATE_EMPTY")
  let y: number, m: number, d: number
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v)
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v)
  if (iso) {
    y = Number(iso[1]); m = Number(iso[2]); d = Number(iso[3])
  } else if (dmy) {
    d = Number(dmy[1]); m = Number(dmy[2]); y = Number(dmy[3])
  } else {
    throw new CellFault("DATE_SHAPE")
  }
  const date = new Date(Date.UTC(y, m - 1, d))
  const ok = y >= 1900 && date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
  if (!ok) throw new CellFault("DATE_UNREAL", { value: `${d}.${m}.${y}` })
  return { date, year: y, month: m, day: d }
}

/** MALE, FEMALE, M, F, ذكر, أنثى. */
export function parseGender(raw: string): "MALE" | "FEMALE" {
  const v = foldName(raw)
  if (["male", "m", "ذكر"].includes(v)) return "MALE"
  if (["female", "f", "انثي"].includes(v)) return "FEMALE"
  throw new CellFault("GENDER")
}

/**
 * A phone: a 9-digit number that begins with 7 lost its leading 0 in Excel —
 * the 0 is added and the change is REPORTED. A scientific form like
 * 9.67771E+11 means Excel destroyed the number: a fault.
 */
export function parsePhone(raw: string): { phone: string; fixed: boolean } {
  const v = foldDigits(String(raw ?? "").trim())
  if (!v) return { phone: "", fixed: false }
  if (/^\d+([.,]\d+)?E\+?\d+$/i.test(v)) throw new CellFault("PHONE_DESTROYED")
  if (/[^\d+\s().\-/]/.test(v)) throw new CellFault("PHONE_SHAPE")
  const digits = v.replace(/\D/g, "")
  if (digits.length < 7 || digits.length > 15) throw new CellFault("PHONE_SHAPE")
  const phone = v.startsWith("+") ? `+${digits}` : digits
  if (/^7\d{8}$/.test(phone)) return { phone: "0" + phone, fixed: true }
  return { phone, fixed: false }
}

export function parseEmail(raw: string): string {
  const v = raw.trim().toLowerCase()
  if (v.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new CellFault("EMAIL")
  return v
}

/** Father, mother, or other, in both languages. */
export function parseRelationship(raw: string): "FATHER" | "MOTHER" | "OTHER" {
  const v = foldName(raw)
  if (["father", "dad", "اب", "الاب", "والد", "الوالد"].includes(v)) return "FATHER"
  if (["mother", "mom", "mum", "ام", "الام", "والده", "الوالده"].includes(v)) return "MOTHER"
  const others = ["other", "guardian", "brother", "sister", "uncle", "aunt", "grandfather", "grandmother", "اخري", "اخر", "وصي", "ولي امر", "اخ", "اخت", "عم", "عمه", "خال", "خاله", "جد", "جده"]
  if (others.includes(v)) return "OTHER"
  throw new CellFault("RELATIONSHIP")
}

const FREQUENCIES: Record<string, "ONE_TIME" | "MONTHLY" | "TERM" | "ANNUAL"> = {
  one_time: "ONE_TIME", "one time": "ONE_TIME", once: "ONE_TIME", "مره واحده": "ONE_TIME",
  monthly: "MONTHLY", شهري: "MONTHLY", شهريا: "MONTHLY",
  term: "TERM", فصلي: "TERM", فصليا: "TERM",
  annual: "ANNUAL", yearly: "ANNUAL", سنوي: "ANNUAL", سنويا: "ANNUAL",
}

export function parseFrequency(raw: string): "ONE_TIME" | "MONTHLY" | "TERM" | "ANNUAL" {
  const found = FREQUENCIES[foldName(raw)]
  if (!found) throw new CellFault("FREQUENCY")
  return found
}

/** An amount: at most two decimals, round2, 0 to 10000000. */
export function parseAmount(raw: string, max = 10_000_000): number {
  const v = foldDigits(String(raw ?? "").trim().replace(/[,٬\s]/g, "").replace(/٫/g, "."))
  if (!v) throw new CellFault("NUMBER_EMPTY")
  if (!/^[+-]?\d+(\.\d+)?$/.test(v)) throw new CellFault("NUMBER_SHAPE")
  const n = Number(v)
  const r = round2(n)
  if (Math.abs(n - r) > 1e-9) throw new CellFault("DECIMALS")
  if (r < 0 || r > max) throw new CellFault("BETWEEN", { min: 0, max })
  return r
}

/** A whole number between min and max (capacity, grade numbers). */
export function parseIntValue(raw: string, min: number, max: number): number {
  const v = foldDigits(String(raw ?? "").trim())
  if (!v) throw new CellFault("NUMBER_EMPTY")
  if (!/^\d+$/.test(v)) throw new CellFault("NUMBER_WHOLE")
  const n = Number(v)
  if (n < min || n > max) throw new CellFault("BETWEEN", { min, max })
  return n
}

export function parseYesNo(raw: string): boolean {
  const v = foldName(raw)
  if (["yes", "y", "true", "1", "نعم"].includes(v)) return true
  if (["no", "n", "false", "0", "لا"].includes(v)) return false
  throw new CellFault("YES_NO")
}
