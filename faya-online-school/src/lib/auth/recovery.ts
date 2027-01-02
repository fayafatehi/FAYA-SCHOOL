// U1: one-time recovery codes ("I don't have my phone"). Ten per generation,
// shown once in plain text, stored only as a bcrypt hash, each good for one
// sign-in. Ten random bytes are 80 bits — well over the 50 the point asks.
import crypto from "crypto"

import { base32Encode } from "./totp"

export const RECOVERY_CODE_COUNT = 10

/** xxxxx-xxxxx-xxxxx-xxxxx — typed or pasted the same way. 13 bytes are 104
 *  bits; 20 base32 characters is 100 bits, well over the 50 the point asks. */
export function generateRecoveryCodes(): string[] {
  const out: string[] = []
  for (let i = 0; i < RECOVERY_CODE_COUNT; i++) {
    const chars = base32Encode(crypto.randomBytes(13)).slice(0, 20)
    out.push((chars.match(/.{1,5}/g) ?? []).join("-"))
  }
  return out
}

/** The comparison shape: spaces and case do not matter, the dashes do not either. */
export function normalizeRecoveryCode(code: string): string {
  return code.toUpperCase().replace(/[\s-]/g, "")
}
