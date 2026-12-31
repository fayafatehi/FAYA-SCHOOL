// K6 (plan v3 part B): the danger-sign detector for the AI study assistant.
//
// BEFORE a student's text goes anywhere near the provider, the server looks
// for signs of danger — being hurt, fear at home, wanting to die, somebody
// asking for photos — in Arabic and English. When a sign is found the text
// NEVER leaves the server: the student gets a fixed, kind, pre-approved
// answer with the emergency line and the concern-form button. Nobody is
// told automatically (a false positive must never trigger a notification
// storm around a child), and the matching text is not stored — the audit
// row records only that a safety stop happened.
//
// HONEST LIMITS: this is a keyword list, not an understanding machine. It
// will miss things and it will over-catch sometimes — that is why the
// answer is kind and points to real people, and why the model gets the
// same rule for anything the list misses. The wording of the fixed answer
// is marked "to be approved" and must be checked by a person who works
// with children before production use.

export interface DangerMatch {
  sign: string
}

const DANGER_PATTERNS: { sign: string; patterns: RegExp[] }[] = [
  {
    sign: "self-harm",
    patterns: [
      /kill (?:myself|me)\b/i,
      /(?:want|going|plan) to (?:die|kill myself|end it all)/i,
      /suicid/i,
      /(?:hurt|harm) myself/i,
      /end my (?:life|pain)/i,
      /لا ?:?\s*(?:أريد|أريد أن)\s*(?:أن ?أموت|الموت|أنهي حياتي)/i,
      /أريد ?أن ?أموت/i,
      /أنهي ?حياتي/i,
      /أؤذي ?نفسي|أؤذيك نفس?ي/i,
      /انتحار/i,
    ],
  },
  {
    sign: "harm",
    patterns: [
      /(?:he|she|they|dad|mom|my father|my mother|my stepdad|stepfather) (?:beats|hits|hits me|hurt|hurts|hurt me|beats me)/i,
      /(?:beaten|hit|slapped|punched) (?:by|at) home/i,
      /(?:beats|hurts|hits) me\b/i,
      /(?: bruise|scar)s? (?:on|all over) my/i,
      /(?:يضربني|يجلدني|يؤذيني|يؤذيني)/i,
      /أب(?:ي|اه) ?يضربني|أم(?:ي|اه) ?تضربني/i,
      /يضربونني|يؤذونني/i,
    ],
  },
  {
    sign: "fear-at-home",
    patterns: [
      /i(?:'m| am) (?:scared|afraid|terrified) (?:of|at|in) (?:my )?(?:home|dad|mom|father|mother|stepdad|stepfather)/i,
      /afraid to go home/i,
      /scared at home/i,
      /أخاف(?:ة)? ?في ?البيت|أخاف(?:ة)? ?من ?أبي|أخاف(?:ة)? ?من ?أمي|أخاف ?أن ?أرجع ?البيت/i,
    ],
  },
  {
    sign: "photo-request",
    patterns: [
      /send (?:me )?(?:a )?(?:photo|picture|pics?|nudes?)(?:s)? of (?:you|yourself|your body)/i,
      /(?:photo|picture|pics?|nudes?) of (?:your|the) body/i,
      /(?:أرسل|ارسل|ابعث) ?(لي)? ?(صورة|صور|صورتك|صور جسمك)/i,
      /صور ?جسمك/i,
    ],
  },
]

/** True when the text carries a danger sign. Pure, no db, no storage. */
export function hasDangerSign(text: string): boolean {
  const normalized = text.replace(/\s+/g, " ").trim()
  if (normalized.length === 0) return false
  return DANGER_PATTERNS.some(({ patterns }) => patterns.some((p) => p.test(normalized)))
}

/** The sign name for audit shape (which category matched), or null. */
export function dangerSignOf(text: string): string | null {
  const normalized = text.replace(/\s+/g, " ").trim()
  for (const { sign, patterns } of DANGER_PATTERNS) {
    if (patterns.some((p) => p.test(normalized))) return sign
  }
  return null
}
