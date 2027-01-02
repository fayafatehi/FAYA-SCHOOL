// RFC 6238 TOTP implementation using Node crypto (no external dependency).
import crypto from "crypto"

const B32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"

export function base32Encode(buf: Buffer): string {
  let bits = 0
  let value = 0
  let out = ""
  for (const byte of buf) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += B32_ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += B32_ALPHABET[(value << (5 - bits)) & 31]
  return out
}

export function base32Decode(s: string): Buffer {
  let bits = 0
  let value = 0
  const out: number[] = []
  for (const c of s.toUpperCase().replace(/=+$/, "")) {
    const idx = B32_ALPHABET.indexOf(c)
    if (idx === -1) continue
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return Buffer.from(out)
}

export function generateSecret(): string {
  return base32Encode(crypto.randomBytes(20))
}

function hotp(secretB32: string, counter: number): string {
  const key = base32Decode(secretB32)
  const buf = Buffer.alloc(8)
  buf.writeBigUInt64BE(BigInt(counter))
  const h = crypto.createHmac("sha1", key).update(buf).digest()
  const offset = h[h.length - 1] & 0x0f
  const code =
    ((h[offset] & 0x7f) << 24) |
    ((h[offset + 1] & 0xff) << 16) |
    ((h[offset + 2] & 0xff) << 8) |
    (h[offset + 3] & 0xff)
  return String(code % 1000000).padStart(6, "0")
}

export function totpCode(secretB32: string, at: number = Date.now()): string {
  return hotp(secretB32, Math.floor(at / 30000))
}

export function verifyTotp(secretB32: string, code: string, window = 1): boolean {
  return verifyTotpStep(secretB32, code, window) !== null
}

/**
 * U1: the same, but returns WHICH 30-second step matched, so the caller can
 * claim it with a guarded update and the same code counts once.
 */
export function verifyTotpStep(secretB32: string, code: string, window = 1, skipStep?: number): number | null {
  const clean = code.replace(/\s/g, "")
  if (!/^\d{6}$/.test(clean)) return null
  const now = Math.floor(Date.now() / 30000)
  for (let i = -window; i <= window; i++) {
    const step = now + i
    if (skipStep !== undefined && step === skipStep) continue
    if (hotp(secretB32, step) === clean) return step
  }
  return null
}

export function otpauthUrl(email: string, secret: string, issuer = "FAYA-Online-School"): string {
  return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(email)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`
}
