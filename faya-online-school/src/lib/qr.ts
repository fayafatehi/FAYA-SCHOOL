// QR attendance tokens.
// Token format: v1.<classRoomId>.<YYYY-MM-DD>.<hmac-8>
// The HMAC is derived from AUTH_SECRET so tokens cannot be forged; they are
// valid only for the encoded class and date, and only within the same day.

import { createHmac, timingSafeEqual } from "crypto"

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ" // Crockford base32 (no I/L/O/U)

function secretKey(): string {
  const secret = process.env.AUTH_SECRET
  if (!secret || secret.length < 32) {
    throw new Error("AUTH_SECRET missing or too short (min 32 chars)")
  }
  return secret
}

function toBase32(buf: Buffer, length: number): string {
  // Bounded accumulator (stays well below 2^53) to avoid BigInt and keep the
  // build compatible with lower ES targets.
  let acc = 0
  let accBits = 0
  let idx = 0
  let out = ""
  while (out.length < length) {
    while (accBits < 5 && idx < buf.length) {
      acc = acc * 256 + buf[idx++]
      accBits += 8
    }
    if (accBits < 5) break
    accBits -= 5
    out += ALPHABET[Math.floor(acc / 2 ** accBits) % 32]
  }
  return out.padEnd(length, ALPHABET[0])
}

export function toDateKey(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${y}-${m}-${day}`
}

export function generateCheckinToken(classRoomId: string, date: Date): string {
  const dateKey = toDateKey(date)
  const mac = createHmac("sha256", secretKey()).update(`${classRoomId}|${dateKey}`).digest()
  return `v1.${classRoomId}.${dateKey}.${toBase32(mac, 10)}`
}

export interface TokenCheck {
  valid: boolean
  classRoomId?: string
  dateKey?: string
  error?: "MALFORMED" | "EXPIRED" | "BAD_SIGNATURE"
}

export function verifyCheckinToken(token: string, today: Date): TokenCheck {
  const parts = token.trim().split(".")
  if (parts.length !== 4 || parts[0] !== "v1") return { valid: false, error: "MALFORMED" }
  const [, classRoomId, dateKey, sig] = parts
  const expected = toBase32(
    createHmac("sha256", secretKey()).update(`${classRoomId}|${dateKey}`).digest(),
    10
  )
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { valid: false, classRoomId, dateKey, error: "BAD_SIGNATURE" }
  }
  if (dateKey !== toDateKey(today)) {
    return { valid: false, classRoomId, dateKey, error: "EXPIRED" }
  }
  return { valid: true, classRoomId, dateKey }
}

/** Minutes between "HH:mm" and a Date on the same calendar day. */
export function minutesSince(hhmm: string, at: Date): number | null {
  const [h, m] = hhmm.split(":").map((x) => parseInt(x, 10))
  if (Number.isNaN(h) || Number.isNaN(m)) return null
  const start = new Date(at.getFullYear(), at.getMonth(), at.getDate(), h, m, 0, 0)
  return Math.round((at.getTime() - start.getTime()) / 60000)
}
