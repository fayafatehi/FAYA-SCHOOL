// QR document verification codes (receipts & report cards). P8-08.
// Code format: doc.v1.<kind>.<id>.<hmac-10>
// The HMAC is derived from AUTH_SECRET over `${kind}|${id}` so codes cannot be
// forged; /api/v1/verify/[code] resolves them to a minimal public document
// summary without exposing internal relations.

import { createHmac, timingSafeEqual } from "crypto"

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ" // Crockford base32 (no I/L/O/U)

export type DocKind = "RECEIPT" | "REPORT"

const DOC_KINDS: readonly string[] = ["RECEIPT", "REPORT"]

const MAC_LENGTH = 10

function secretKey(): string {
  const secret = process.env.AUTH_SECRET
  if (!secret || secret.length < 32) {
    throw new Error("AUTH_SECRET missing or too short (min 32 chars)")
  }
  return secret
}

function toBase32(buf: Buffer, length: number): string {
  // Bounded accumulator (stays well below 2^53) to avoid BigInt and keep the
  // build compatible with lower ES targets. (Same approach as lib/qr.ts.)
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

function docMac(kind: DocKind, id: string): string {
  return toBase32(createHmac("sha256", secretKey()).update(`${kind}|${id}`).digest(), MAC_LENGTH)
}

/** Printable verification code for a document: doc.v1.<kind>.<id>.<mac> */
export function docCode(kind: DocKind, id: string): string {
  return `doc.v1.${kind}.${id}.${docMac(kind, id)}`
}

/** Timing-safe validation; returns null on any malformed or forged code. */
export function parseDocCode(code: string): { kind: DocKind; id: string } | null {
  const parts = code.trim().split(".")
  if (parts.length !== 5 || parts[0] !== "doc" || parts[1] !== "v1") return null
  const [, , kind, id, mac] = parts
  if (!id || !DOC_KINDS.includes(kind)) return null
  const expected = docMac(kind as DocKind, id)
  const a = Buffer.from(mac)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  return { kind: kind as DocKind, id }
}
