// Phone number comparison for guardian matching (review finding R1, task 12).
//
// Staff type phones in many shapes: "+967 712 345 678", "00967712345678",
// "967-712-345-678", "0771234567". Guardians are matched by the digits only,
// a leading "00" counts the same as a "+", and ONE leading 0 counts the same
// as Yemen's country code (967) — so "0777123456" and "+967777123456" are one
// number. Saved phone numbers are never rewritten — this is only for
// comparing.

/** Digits of a phone number for COMPARISON only: a leading 00 drops like a +
 * prefix, and a single leading 0 counts as Yemen (967). */
export function normalizePhone(phone: string | null | undefined): string {
  if (!phone) return ""
  let digits = phone.replace(/\D/g, "")
  if (digits.startsWith("00")) digits = digits.slice(2)
  if (digits.startsWith("0")) digits = "967" + digits.slice(1)
  return digits
}

/** True when two saved phone numbers are the same number. */
export function phonesMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const na = normalizePhone(a)
  const nb = normalizePhone(b)
  return na.length > 0 && na === nb
}
