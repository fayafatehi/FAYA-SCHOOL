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
  const da = normalizePhone(a)
  const db = normalizePhone(b)
  return da.length > 0 && da === db
}

// ─── U2 point 9: the OUTBOUND shape ─────────────────────────────────────────
//
// One function that puts a phone number into the international form,
// +967771000119, or says it cannot read it (null). Nothing is guessed: a
// number this function cannot read is FAILED with BAD_PHONE downstream.
// The saved number in the database is never changed.

const YE_COUNTRY_CODE = "967"

/**
 * The international form of a phone number, or null when it cannot be read.
 *  - A number that already carries a country code (+967…, 00967…) keeps it.
 *  - A 9-digit number that begins with 7 and has no 0 is Yemen (771000119).
 *  - A number with the local 0 (0771000119) drops the 0 and adds +967.
 *  - A number typed with the country code and no plus (967771000119) keeps it.
 *  - Digits, spaces, dashes and parentheses are fine; letters are not.
 */
export function toInternationalPhone(raw: string | null | undefined): string | null {
  if (!raw) return null
  let cleaned = String(raw).trim()
  if (/[a-zA-Z]/.test(cleaned)) return null
  cleaned = cleaned.replace(/[\s().-]/g, "")

  if (cleaned.startsWith("+")) {
    const digits = cleaned.slice(1)
    if (!/^\d{8,15}$/.test(digits)) return null
    return `+${digits}`
  }
  if (cleaned.startsWith("00")) {
    const digits = cleaned.slice(2)
    if (!/^\d{8,15}$/.test(digits)) return null
    return `+${digits}`
  }
  if (!/^\d{7,15}$/.test(cleaned)) return null

  // A local Yemen number: 07XXXXXXXXX (drops the 0) or 7XXXXXXXX (9 digits).
  if (cleaned.length === 9 && cleaned.startsWith("7")) {
    return `+${YE_COUNTRY_CODE}${cleaned}`
  }
  if (cleaned.length === 10 && cleaned.startsWith("0")) {
    return `+${YE_COUNTRY_CODE}${cleaned.slice(1)}`
  }
  // A number with the country code typed without the plus.
  if (cleaned.length === 12 && cleaned.startsWith(YE_COUNTRY_CODE)) {
    return `+${cleaned}`
  }
  // Anything else: never guessed.
  return null
}

/** The last three digits only — the history screen shows no full number. */
export function maskPhone(recipient: string | null | undefined): string | null {
  if (!recipient) return null
  const digits = recipient.replace(/\D/g, "")
  return `•••${digits.slice(-3)}`
}

/** For e-mail: the first letter of the local part and the domain. */
export function maskEmail(recipient: string | null | undefined): string | null {
  if (!recipient || !recipient.includes("@")) return null
  const [local, domain] = recipient.split("@")
  return `${local.slice(0, 1)}•••@${domain}`
}
