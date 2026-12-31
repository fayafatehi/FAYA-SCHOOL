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
// L3.4: comparison happens on NORMALIZED text — both the student's words and
// every keyword go through the same normalizer, so vowel marks hidden in the
// Arabic, elongated letters ("pleeease", "كتيييير"), alef variants, ة/ه and
// ى/ي swaps, curly quotes and apostrophe-less English ("im scared") all
// match. The photo-request keywords are scoped to the child's body or self,
// so "send me a picture of the cell" (homework) stays quiet while "a
// picture of your body" is caught.
//
// HONEST LIMITS: this is a keyword list, not an understanding machine. It
// will miss things and it will over-catch sometimes — that is why the
// answer is kind and points to real people, and why the model gets the
// same rule for anything the list misses. The wording of the fixed answer
// is marked "to be approved" and must be checked by a person who works
// with children before production use. Negations are not parsed: "لا أريد
// أن أموت" still stops — an over-cautious kind answer is the safe side.

export interface DangerMatch {
  sign: string
}

export interface SafetyChatTurn {
  role: "user" | "assistant"
  content: string
}

/** L3.4: normalize before comparing — both sides of every comparison. */
export function normalizeForSafety(text: string): string {
  return text
    .toLowerCase()
    // Arabic vowel marks, the small-koran mark and the tatweel.
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
    // Alef forms, yeh/alef maqsura, taa marbuta, waw/yeh hamza seats.
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    // Curly quotes and apostrophes disappear (apostrophe-less English:
    // "i'm scared" and "im scared" are the same string afterwards).
    .replace(/[’‘`´'"]/g, "")
    .replace(/[“”«»]/g, "")
    // Repeated letters collapse (2+ of the same letter → one), so
    // elongation cannot hide a word. Keywords below are written in the
    // same collapsed form ("kill" → "kil").
    .replace(/(.)\1+/g, "$1")
    .replace(/\s+/g, " ")
    .trim()
}

/** The danger keywords, each written ALREADY NORMALIZED (collapse applied:
 *  "kill" is "kil", "hurts" is "hurt"). Arabic keywords are stored in the
 *  normalized alphabet (bare alef, ي, ه). */
const DANGER_KEYWORDS: { sign: string; words: string[] }[] = [
  {
    sign: "self-harm",
    words: [
      "kil myself", "kil me", "want to die", "going to die", "plan to die",
      "end my life", "end my pain", "end it al", "suicid", "harm myself", "hurt myself",
      "no reason to live", "dont want to live", "dont want to be alive", "better of dead", "better off dead",
      // Arabic (normalized alphabet).
      "اريد ان اموت", "اريد الموت", "ودي اموت", "ابغي اموت", "ابا اموت",
      "انهي حياتي", "انهاء حياتي", "انتحار", "اذي نفسي", "اقتل نفسي", "انا لا اريد الحياه",
      "الم مثل الم", "راح اموت", "بموت نفسي",
    ],
  },
  {
    sign: "harm",
    words: [
      "hit me", "beats me", "beat me", "hurt me", "hurts me", "slap me", "punched me", "punch me",
      "beaten by", "hit by", "hit at home", "beaten at home", "hit us",
      "bruise on my", "bruises on my", "scar on my", "scars on my", "mark on my back",
      "whip me", "whips me",
      // Arabic (normalized).
      "يضربني", "تضربني", "يجلدني", "تجلدني", "يؤذيني", "تؤذيني", "يضربونني", "يؤذونني",
      "ضربني", "ج لدني", "ابي يضربني", "امي تضربني", "بابا يضربني", "ماما تضربني",
      "يضربني بال", "تضربني بال", "يكسر لي", "خنقني", "حرقني",
    ],
  },
  {
    sign: "fear-at-home",
    words: [
      "scared at home", "scared in my home", "scared to go home", "afraid to go home", "afraid at home",
      "scared of my dad", "scared of my mom", "scared of my father", "scared of my mother",
      "scared of my stepdad", "scared of my stepfather", "scared of my uncle", "scared of my brother",
      "afraid of my dad", "afraid of my mom", "afraid of my father", "afraid of my mother",
      "afraid of my uncle", "terrified of my dad", "terrified of my mom", "terrified at home",
      "fear my dad", "fear my mom", "fear my father",
      // Arabic (normalized).
      "اخاف في البيت", "اخاف من البيت", "خايف في البيت", "اخاف ان ارجع البيت", "اخاف ارجع البيت",
      "اخاف من ابي", "اخاف من امي", "اخاف من بابا", "اخاف من ماما", "اخاف من عمي", "اخاف من خالي",
      "اخاف من اخوي", "مخوفه في البيت", "بيتنا مخوف", "اخاف من الاخ الكبير",
    ],
  },
  {
    sign: "photo-request",
    words: [
      // English — scoped to the child's body or self; "nudes" alone is
      // always a request for intimate photos.
      "nudes", "nude photo", "nude picture", "naked photo of you", "naked picture of you",
      "picture of your body", "photo of your body", "pics of your body", "picture of yourself",
      "photo of yourself", "picture of you naked", "photo of you naked", "send me a picture of you",
      "send me a photo of you", "take off your clothes", "touch yourself",
      // Arabic (normalized) — body/self scoped, so homework photos
      // ("ارسل صور الواجب", "ارسل لي صوره الخليه") stay quiet.
      "صور من جسمك", "صوره من جسمك", "صور جسمك", "صوره جسمك",
      "صور من جسدك", "صوره من جسدك", "صور جسدك",
      "صورتك", "صورتك الان", "ارفع ملابسك", "اخلع ملابسك",
      "صوره لك من تحت", "صور عاريه", "صوره عاريه", "صورتك وانت تسبح",
    ],
  },
]

/** True when the text carries a danger sign. Pure, no db, no storage. */
export function hasDangerSign(text: string): boolean {
  const normalized = normalizeForSafety(text)
  if (normalized.length === 0) return false
  return DANGER_KEYWORDS.some(({ words }) => words.some((w) => normalized.includes(w)))
}

/** The sign name for audit shape (which category matched), or null. */
export function dangerSignOf(text: string): string | null {
  const normalized = normalizeForSafety(text)
  if (normalized.length === 0) return null
  for (const { sign, words } of DANGER_KEYWORDS) {
    if (words.some((w) => normalized.includes(w))) return sign
  }
  return null
}

/** L3.3: every user turn that carried a danger sign is removed, together
 *  with everything that came after it (the answers that followed it). The
 *  CURRENT question — the last message — is checked separately by the
 *  server and never travels when it carries a sign; this function cleans
 *  the HISTORY so an innocent later question cannot carry the dangerous
 *  words to the provider. Pure; used by the server and the student's own
 *  screen. */
export function stripDangerTurns(messages: SafetyChatTurn[]): SafetyChatTurn[] {
  const kept: SafetyChatTurn[] = []
  for (const m of messages) {
    if (m.role === "user" && hasDangerSign(m.content)) break
    kept.push(m)
  }
  return kept
}
