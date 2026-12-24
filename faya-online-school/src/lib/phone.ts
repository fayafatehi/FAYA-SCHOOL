// Phone number comparison for guardian matching (review finding R1).
//
// Staff type phones in many shapes: "+967 712 345 678", "00967712345678",
// "967-712-345-678". Guardians are matched by the digits only, and a leading
// "00" counts the same as a "+", so "+967…" and "00967…" are one number.
// Saved phone numbers are never rewritten — this is only for comparing.

/** Digits of a phone number, with a leading 00 dropped like a + prefix. */
export function normalizePhone(phone: string | null | undefined): string {
  if (!phone) return ""
  const digits = phone.replace(/\D/g, "")
  return digits.startsWith("00") ? digits.slice(2) : digits
}

/** True when two saved phone numbers are the same number. */
export function phonesMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const na = normalizePhone(a)
  const nb = normalizePhone(b)
  return na.length > 0 && na === nb
}
