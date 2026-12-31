// FUT-07 batch 2: the Arabic pronunciation coach — the pure pieces.
//
// The student reads a target line aloud in the browser; the server
// transcribes it with the same provider chain as the voice study assistant
// (src/lib/speech.ts) and this module scores the transcript against the
// target. HONEST FRAMING: there is no acoustic pronunciation model here —
// the coach compares what the transcriber HEARD with the target text, with
// Arabic-aware normalization so harakat, alef forms and ta-marbuta cannot
// fail a correct reading. That is a real, explainable signal, not a magic
// score, and the student always sees what was heard.
//
// The practice lines are a curated static bank (letters, words, sentences)
// shipped in this file — no schema, no database rows. Nothing about an
// attempt is persisted: the audio is transcribed in memory and only the
// score's shape (chars, score, band) reaches the audit log, never the words.

export type PracticeDifficulty = "LETTERS" | "WORDS" | "SENTENCES"

export interface PracticeLine {
  id: string
  difficulty: PracticeDifficulty
  /** The target, WITH diacritics — the student reads every mark. */
  text: string
  translationEn: string
}

/** The curated practice bank. Letters for the youngest grades, then words,
 *  then sentences. */
export const PRACTICE_LINES: PracticeLine[] = [
  { id: "letters-1", difficulty: "LETTERS", text: "أَلِف بَاء تَاء ثَاء", translationEn: "Alif, ba, ta, tha" },
  { id: "letters-2", difficulty: "LETTERS", text: "جِيم حَاء خَاء دَال", translationEn: "Jim, ha, kha, dal" },
  { id: "letters-3", difficulty: "LETTERS", text: "رَاء زَاي سِين شِين", translationEn: "Ra, zay, sin, shin" },
  { id: "words-1", difficulty: "WORDS", text: "كِتَاب", translationEn: "book" },
  { id: "words-2", difficulty: "WORDS", text: "مَدْرَسَة", translationEn: "school" },
  { id: "words-3", difficulty: "WORDS", text: "قِطَّة", translationEn: "cat" },
  { id: "words-4", difficulty: "WORDS", text: "شَمْس", translationEn: "sun" },
  { id: "words-5", difficulty: "WORDS", text: "مَطَر", translationEn: "rain" },
  { id: "words-6", difficulty: "WORDS", text: "أُسْرَة", translationEn: "family" },
  { id: "sentences-1", difficulty: "SENTENCES", text: "أَنَا أَذْهَبُ إِلَى المَدْرَسَةِ كُلَّ صَبَاحٍ", translationEn: "I go to school every morning" },
  { id: "sentences-2", difficulty: "SENTENCES", text: "العِلْمُ نُورٌ وَالأَدَبُ زِينَةٌ", translationEn: "Knowledge is light, and literature is an ornament" },
  { id: "sentences-3", difficulty: "SENTENCES", text: "أُحِبُّ قِرَاءَةَ الكُتُبِ فِي الوَقْتِ الفَارِغِ", translationEn: "I love reading books in my free time" },
  { id: "sentences-4", difficulty: "SENTENCES", text: "وَصَلْنَا إِلَى المَدْرَسَةِ عَلَى الوَقْتِ", translationEn: "We arrived at school on time" },
]

export function findPracticeLine(lineId: string): PracticeLine | undefined {
  return PRACTICE_LINES.find((l) => l.id === lineId)
}

/** The difficulty the student's grade level points at: letters for the
 *  youngest three grades, words through grade 6, sentences above. */
export function recommendedDifficulty(level: number | null): PracticeDifficulty | null {
  if (level === null) return null
  if (level <= 3) return "LETTERS"
  if (level <= 6) return "WORDS"
  return "SENTENCES"
}

/** Arabic-aware normalization: harakat, shadda, sukun and dagger alif are
 *  stripped, tatweel removed, alef forms unified, ى→ي, ة→ه, everything that
 *  is not an Arabic letter or a space dropped, spaces collapsed. A correct
 *  reading with different diacritic markup than the target scores equal. */
export function normalizeArabicText(raw: string): string {
  return raw
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "") // harakat, shadda, sukun, dagger alif, tatweel
    .replace(/[\u0623\u0625\u0622\u0671]/g, "\u0627") // أ إ آ ٱ → ا
    .replace(/\u0649/g, "\u064A") // ى → ي
    .replace(/\u0629/g, "\u0647") // ة → ه
    .replace(/[^\u0621-\u064A\s]/g, " ") // anything else out of the Arabic block → space
    .replace(/\s+/g, " ")
    .trim()
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  if (a.length === 0) return b.length
  if (b.length === 0) return a.length
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = cur
  }
  return prev[b.length]
}

/** Character similarity in [0,1] between two normalized words. */
function wordSimilarity(a: string, b: string): number {
  if (a.length === 0 && b.length === 0) return 1
  const far = Math.max(a.length, b.length)
  if (far === 0) return 1
  return 1 - levenshtein(a, b) / far
}

const OK_THRESHOLD = 0.85
const CLOSE_THRESHOLD = 0.5
const EXTRA_PENALTY = 5

export interface PronunciationWord {
  word: string
  status: "OK" | "CLOSE" | "MISSED"
  /** What the coach heard instead — shown on CLOSE and MISSED words when
   *  something plausible was heard. */
  heard?: string
}

export interface PronunciationScore {
  score: number
  band: "EXCELLENT" | "GOOD" | "PRACTICE"
  words: PronunciationWord[]
  /** Heard words that matched nothing — insertions. */
  extras: string[]
}

/** Splits text into words and normalizes each one, keeping the raw word
 *  alongside its normalized form — the comparison runs normalized, the
 *  student sees their own raw words. Words that normalize to nothing
 *  (punctuation-only) are dropped from both arrays together. */
function splitWords(text: string): { raw: string[]; norm: string[] } {
  const raw: string[] = []
  const norm: string[] = []
  for (const w of text.split(/\s+/)) {
    const n = normalizeArabicText(w)
    if (!n) continue
    raw.push(w)
    norm.push(n)
  }
  return { raw, norm }
}

/** Scores the heard transcript against the target line: each target word
 *  takes its best unconsumed heard word; 0.85+ similarity counts in full,
 *  0.5+ counts half, leftovers are reported as insertions. */
export function scorePronunciation(target: string, heard: string): PronunciationScore {
  const t = splitWords(target)
  const h = splitWords(heard)
  const consumed = new Array<boolean>(h.norm.length).fill(false)
  const words: PronunciationWord[] = []

  for (let ti = 0; ti < t.norm.length; ti++) {
    let bestIndex = -1
    let bestSim = 0
    for (let i = 0; i < h.norm.length; i++) {
      if (consumed[i]) continue
      const sim = wordSimilarity(t.norm[ti], h.norm[i])
      if (sim > bestSim) {
        bestSim = sim
        bestIndex = i
      }
    }
    if (bestIndex >= 0 && bestSim >= OK_THRESHOLD) {
      consumed[bestIndex] = true
      words.push({ word: t.raw[ti], status: "OK" })
    } else if (bestIndex >= 0 && bestSim >= CLOSE_THRESHOLD) {
      consumed[bestIndex] = true
      words.push({ word: t.raw[ti], status: "CLOSE", heard: h.raw[bestIndex] })
    } else {
      words.push({ word: t.raw[ti], status: "MISSED", heard: bestIndex >= 0 ? h.raw[bestIndex] : undefined })
    }
  }

  const extras = h.raw.filter((_, i) => !consumed[i])
  const credit = words.reduce((s, w) => s + (w.status === "OK" ? 1 : w.status === "CLOSE" ? 0.5 : 0), 0)
  const raw = t.norm.length === 0 ? 0 : (credit / t.norm.length) * 100
  const score = Math.max(0, Math.min(100, Math.round(raw - extras.length * EXTRA_PENALTY)))
  const band = score >= 85 ? "EXCELLENT" : score >= 60 ? "GOOD" : "PRACTICE"
  return { score, band, words, extras }
}
