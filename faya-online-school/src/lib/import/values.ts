// T3: cell values. Dates in three shapes (always DAY first), Arabic digits,
// gender words in both languages, phones that Excel destroyed, and amounts
// with at most two decimals.

import { round2 } from "@/lib/finance-extras"

const AR_DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/g
export function foldDigits(v: string): string {
  return v.replace(AR_DIGITS, (d) => String(d.charCodeAt(0) & 0x0f))
}

export class CellFault extends Error {
  constructor(readonly message: string) {
    super(message)
  }
}

export interface DateValue {
  date: Date
  /** For the screen: "5 April 2013" / "٥ أبريل ٢٠١٣" is built from the parts. */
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
  if (!v) throw new CellFault("The date is empty")
  let y: number, m: number, d: number
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v)
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v)
  if (iso) {
    y = Number(iso[1]); m = Number(iso[2]); d = Number(iso[3])
  } else if (dmy) {
    d = Number(dmy[1]); m = Number(dmy[2]); y = Number(dmy[3])
  } else {
    throw new CellFault("The date is not in 2013-04-05, 05/04/2013 or 5-4-2013 shape (day first)")
  }
  const date = new Date(Date.UTC(y, m - 1, d))
  const ok = date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
  if (!ok) {
    throw new CellFault(`${d}.${m}.${y} is not a real date`)
  }
  return { date, year: y, month: m, day: d }
}

/** MALE, FEMALE, M, F, ذكر, أنثى. */
export function parseGender(raw: string): "MALE" | "FEMALE" {
  const v = foldDigits(String(raw ?? "").trim().toLowerCase())
  if (["male", "m", "ذكر"].includes(v)) return "MALE"
  if (["female", "f", "أنثى", "انثى"].includes(v)) return "FEMALE"
  throw new CellFault("The gender is not MALE, FEMALE, M, F, ذكر or أنثى")
}

/**
 * A phone: the 9-digit number that begins with 7 lost its leading 0 in
 * Excel — it is fixed (0 added) and the fix is REPORTED. A scientific
 * form like 9.67771E+11 means Excel destroyed the number: a fault.
 */
export function parsePhone(raw: string): { phone: string; fixed: boolean } {
  const v = foldDigits(String(raw ?? "").trim())
  if (!v) return { phone: "", fixed: false }
  if (/^\d+(\.\d+)?E\+\d+$/i.test(v) || /^\d+E\d*$/i.test(v)) {
    throw new CellFault("Excel destroyed this phone (scientific form like 9.67771E+11) — format the column as text and copy the digits")
  }
  const digits = v.replace(/[^\d+]/g, "")
  if (/^7\d{8}$/.test(digits)) {
    return { phone: "0" + digits, fixed: true }
  }
  if (digits.replace(/\D/g, "").length < 7) {
    throw new CellFault("The phone is too short to be a number")
  }
  return { phone: digits, fixed: false }
}

/** An amount: at most two decimals, round2, 0 to 10000000. */
export function parseAmount(raw: string, max = 10_000_000): number {
  const v = foldDigits(String(raw ?? "").trim().replace(/,/g, ""))
  if (!v) throw new CellFault("The amount is empty")
  const n = Number(v)
  if (!Number.isFinite(n)) throw new CellFault("The amount is not a number")
  const r = round2(n)
  if (Math.abs(n - r) > 1e-9) throw new CellFault("The amount carries more than two decimals")
  if (r < 0 || r > max) throw new CellFault(`The amount must be between 0 and ${max}`)
  return r
}

/** A whole number between min and max (capacity, grade numbers). */
export function parseIntValue(raw: string, min: number, max: number, label = "The number"): number {
  const v = foldDigits(String(raw ?? "").trim())
  if (!v || !/^\d+$/.test(v)) throw new CellFault(`${label} is not a whole number`)
  const n = Number(v)
  if (n < min || n > max) throw new CellFault(`${label} must be between ${min} and ${max}`)
  return n
}

export function parseYesNo(raw: string): boolean {
  const v = foldDigits(String(raw ?? "").trim().toLowerCase())
  if (["yes", "y", "true", "1", "نعم"].includes(v)) return true
  if (["no", "n", "false", "0", "لا"].includes(v)) return false
  throw new CellFault("The value is not yes or no")
}
