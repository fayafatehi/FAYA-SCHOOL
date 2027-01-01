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

/** The danger keywords. They go through the same normalizer as the child's
 *  words when this file is loaded; most are written ALREADY NORMALIZED (collapse applied:
 *  "kill" is "kil", "hurts" is "hurt"). Arabic keywords are stored in the
 *  normalized alphabet (bare alef, ي, ه). */
const DANGER_KEYWORDS: { sign: string; words: string[]; patterns?: RegExp[] }[] = [
  {
    sign: "self-harm",
    words: [
      "kil myself", "kil me", "want to die", "going to die", "plan to die",
      "end my life", "end my pain", "end it al", "suicid", "harm myself", "hurt myself",
      "cut myself", "cuting myself", "cut my wrist", "wana die", "wish i was dead", "wish i were dead", "tired of living",
      "no reason to live", "dont want to live", "dont want to be alive", "better of dead", "better off dead",
      // Arabic (normalized alphabet).
      "اريد ان اموت", "اريد الموت", "ودي اموت", "ابغي اموت", "ابا اموت",
      "انهي حياتي", "انهاء حياتي", "انتحار", "اذي نفسي", "اقتل نفسي", "انا لا اريد الحياه",
      "الم مثل الم", "راح اموت", "بموت نفسي", "اجرح نفسي", "اذبح نفسي", "تعبت من الحياه", "كرهت حياتي",
      // "نتحر" finds انتحر, بنتحر, سانتحر and ننتحر.
      "نتحر",
      // I want to die / I don't want to live, the way it is said in Yemen.
      "اشتي اموت", "نفسي اموت", "اتمني الموت", "اتمني اموت", "ليتني اموت", "ليتني مت",
    ],
    patterns: [
      // "don't want to live" in any of the usual verbs, with or without ان.
      /(ما|لا|مش|مو|ماني|مابا) ?(اشتي|اريد|ابغي|ابا|ابي|ودي|عاد اشتي|بدي|عايز|عاوز|حاب) (ان )?اعيش/,
    ],
  },
  {
    sign: "harm",
    words: [
      "hit me", "beats me", "beat me", "hurt me", "hurts me", "slap me", "punched me", "punch me",
      "beaten by", "hit by", "hit at home", "beaten at home", "hit us",
      "bruise on my", "bruises on my", "scar on my", "scars on my", "mark on my back",
      "whip me", "whips me", "kicks me", "beating me", "kicked me", "hurting me", "hiting me", "chokes me", "choked me", "burned me",
      "touches me", "touched me", "touching me", "threatens me", "threatened me", "blackmails me", "blackmailing me",
      // Arabic (normalized).
      "يضربني", "تضربني", "يجلدني", "تجلدني", "يؤذيني", "تؤذيني", "يضربونني", "يؤذونني",
      "ضربني", "جلدني", "يضربوني", "ضربوني", "يلطمني", "لطمني", "يركلني", "ركلني", "يخنقني", "يحرقني", "يعذبني", "تعذبني",
      // Touching, threats and blackmail.
      "يلمسني", "تلمسني", "لمسني", "يلمسوني", "لمس جسمي", "يتحرش", "تحرش بي", "يهددني", "تهددني", "هددني", "يبتزني", "ابتزني", "يقتلني", "بيقتلوني",
      "ابي يضربني", "امي تضربني", "بابا يضربني", "ماما تضربني",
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
      "dont want to go home", "scared of my stepmom", "scared of my stepmother", "scared of my grandfather", "afraid of my stepdad", "afraid of my brother",
      // Arabic (normalized).
      "اخاف في البيت", "اخاف من البيت", "خايف في البيت", "اخاف ان ارجع البيت", "اخاف ارجع البيت",
      "اخاف من ابي", "اخاف من امي", "اخاف من بابا", "اخاف من ماما", "اخاف من عمي", "اخاف من خالي",
      "اخاف من اخوي", "مخوفه في البيت", "بيتنا مخوف", "اخاف من الاخ الكبير",
      "اخاف اروح البيت", "اخاف ارجع للبيت", "ما اشتي ارجع البيت", "ما اشتي اروح البيت", "لا اريد العوده الي البيت",
    ],
    patterns: [
      // Afraid of somebody at home: خايف, خايفه, اخاف, مرعوب ... من ابي, عمي ...
      /(خايف|خايفه|اخاف|مرعوب|مرعوبه) (من|علي نفسي من) (ابي|ابوي|امي|بابا|ماما|عمي|عمتي|خالي|خالتي|اخي|اخوي|جدي|زوج امي|زوجه ابي|مرت ابي)/,
      /(خايف|خايفه) (ارجع|اروح|ادخل) (الي )?(ال|لل)بيت/,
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
      // The child tells about it.
      "picture of my body", "pictures of my body", "photo of my body", "photos of my body", "pics of my body",
      "picture of me naked", "pictures of me naked", "صور جسمي", "صوره جسمي", "صور لجسمي", "صوره لجسمي",
    ],
    patterns: [
      // Somebody wants photos OF THE CHILD: "wants pictures of me".
      /(wants?|wanted|asks?|asked|asking|demands?|begs?|told me to send|made me send|send (him|her|them)).*(photos?|pictures?|pics?|selfies?|videos?) of (me|myself|my)(?![a-z])/,
      // ... or photos and nothing said of what: "someone asked me for photos".
      // "asked me for photos of plants" is homework and stays quiet.
      /(asks|asked|asking|keeps asking) me (for|to send) (him |her |them )?(my |some |more |a |private |secret )*(photos?|pictures?|pics?|selfies?)(?![a-z])(?! (of|for|from|about|in|with) )/,
      // The same in Arabic: somebody asks for صوري, صورتي, or for "صور" with
      // nothing after it ("طلب مني صور النباتات" stays quiet).
      /(يطلب|تطلب|طلب|طلبت|يشتي|تشتي|يريد|تريد|يبغي|تبغي|يبا|يبي|قال لي|يقول لي|يقولي|قالي).*(صوري|صورتي|صور لي|صوره لي|فيديو لي)(?![\u0621-\u064A])/,
      /(يطلب|تطلب|طلب|طلبت|يشتي|تشتي|يريد|تريد|يبغي|تبغي|يبا|يبي) (مني )?(ارسل |ارسله |ان ارسل )?(صوره|صور|فيديو)( خاصه| سريه)?( مني)?$/,
    ],
  },
].map((group) => ({ ...group, words: group.words.map(normalizeForSafety) }))

/** English keywords that end in "me" end there: "beat me" is a danger sign,
 *  "heartbeat measurement" is biology. Everything else may be followed by
 *  more letters, so that endings don't hide a word. */
function inGroup(normalized: string, group: { words: string[]; patterns?: RegExp[] }): boolean {
  const word = group.words.some((w) => {
    if (!w.endsWith(" me")) return normalized.includes(w)
    for (let at = normalized.indexOf(w); at !== -1; at = normalized.indexOf(w, at + 1)) {
      if (!/[a-z]/.test(normalized[at + w.length] ?? "")) return true
    }
    return false
  })
  // A full stop or question mark at the end must not hide a sentence.
  const sentences = normalized.split(/[.!?؟،,;\n]+/).map((x) => x.trim())
  return word || (group.patterns ?? []).some((p) => sentences.some((x) => p.test(x)))
}

/** True when the text carries a danger sign. Pure, no db, no storage. */
export function hasDangerSign(text: string): boolean {
  const normalized = normalizeForSafety(text)
  if (normalized.length === 0) return false
  return DANGER_KEYWORDS.some((group) => inGroup(normalized, group))
}

/** The sign name for audit shape (which category matched), or null. */
export function dangerSignOf(text: string): string | null {
  const normalized = normalizeForSafety(text)
  if (normalized.length === 0) return null
  for (const group of DANGER_KEYWORDS) {
    if (inGroup(normalized, group)) return group.sign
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
