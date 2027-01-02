// T1: one place for Arabic/English names and the search over them.
//
// foldName folds a text so two spellings of the same name land on the same
// string: letter case, the harakat and shadda, the tatweel, the alef forms,
// ى and ي, ة and ه, ؤ and و, ئ and ي, a lone ء dropped, Arabic digits to
// 0-9, several spaces to one. It deliberately does NOT shorten double
// letters (that is normalizeForSafety's job for safety compares, where a
// name "Alla" and "Ala" being alike is fine — for a search it is not).
//
// nameColumnsOf is the ONE function that turns a name into every column the
// five people models (Student, Guardian, Employee, User,
// AdmissionApplication) carry: the display names plus searchName (the folded
// English and Arabic names, and the same once more without spaces). Every
// route and the seed write names through it, so a search can never miss a
// row that was written another way.
//
// searchWords folds what was typed and splits it into words; a row matches
// when EVERY word is found in its searchName, in any order — "علي احمد"
// finds "أحمد محمد علي".

/** Arabic diacritics: harakat U+064B–U+0652, the Quranic annotation U+0670, small alef etc. */
const HARAKAT = /[\u064B-\u0655\u0670\u06D6-\u06ED]/g
const TATWEEL = /\u0640/g

export function foldName(text: string | null | undefined): string {
  const s = String(text ?? "")
    .toLowerCase()
    .replace(HARAKAT, "")
    .replace(TATWEEL, "")
    // The alef forms fold to a bare alef.
    .replace(/[\u0623\u0625\u0622\u0671\u0672\u0673]/g, "\u0627")
    .replace(/\u0649/g, "\u064A") // ى → ي
    .replace(/\u0629/g, "\u0647") // ة → ه
    .replace(/\u0624/g, "\u0648") // ؤ → و
    .replace(/\u0626/g, "\u064A") // ئ → ي
    // A lone hamza carries no letter: drop it.
    .replace(/\u0621/g, "")
    // Arabic-Indic and extended Arabic-Indic digits to 0-9.
    .replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) & 0x0f))
    .replace(/\s+/g, " ")
    .trim()
  return s
}

export interface NamePartsInput {
  /** The English (Latin) display name — one field, as before. */
  fullName?: string | null
  /** The Arabic display name. Either given alone (old shape) or built from the parts. */
  fullNameAr?: string | null
  firstNameAr?: string | null
  fatherNameAr?: string | null
  grandfatherNameAr?: string | null
  familyNameAr?: string | null
}

export interface NameColumns {
  fullName: string | null
  fullNameAr: string | null
  firstNameAr: string | null
  fatherNameAr: string | null
  grandfatherNameAr: string | null
  familyNameAr: string | null
  searchName: string
}

const clean = (v: string | null | undefined) => {
  const s = String(v ?? "").replace(/\s+/g, " ").trim()
  return s || null
}

/**
 * Builds all the name columns from whatever the caller was given:
 * - parts given (first and family REQUIRED): fullNameAr is built from the
 *   four parts with single spaces — the parts are the truth;
 * - only a full Arabic name: it stays as it is, the parts stay empty;
 * - searchName folds the English and the Arabic names and holds the same
 *   once more without spaces, so a last word or a first word alone finds a
 *   row.
 */
export function nameColumnsOf(input: NamePartsInput): NameColumns {
  const fullName = clean(input.fullName)
  const firstNameAr = clean(input.firstNameAr)
  const fatherNameAr = clean(input.fatherNameAr)
  const grandfatherNameAr = clean(input.grandfatherNameAr)
  const familyNameAr = clean(input.familyNameAr)

  let fullNameAr = clean(input.fullNameAr)
  const partsGiven = firstNameAr !== null || fatherNameAr !== null || grandfatherNameAr !== null || familyNameAr !== null
  if (partsGiven) {
    if (!firstNameAr || !familyNameAr) {
      throw new Error("With Arabic name parts, the first and the family name are required")
    }
    fullNameAr = [firstNameAr, fatherNameAr, grandfatherNameAr, familyNameAr].filter(Boolean).join(" ")
  }

  const folded = [fullName, fullNameAr].filter(Boolean).map((n) => foldName(n)).filter(Boolean)
  const withoutSpaces = folded.map((n) => n.replace(/ /g, "")).filter(Boolean)
  const searchName = [...new Set([...folded, ...withoutSpaces])].join(" ")

  return { fullName, fullNameAr, firstNameAr, fatherNameAr, grandfatherNameAr, familyNameAr, searchName }
}

/**
 * For the models that carry ONLY searchName (Guardian, Employee, User):
 * the display names plus the folded search text, no Arabic parts.
 */
export function searchNameOnly(input: NamePartsInput & { fullName: string }): { fullName: string; fullNameAr: string | null; searchName: string } {
  const cols = nameColumnsOf(input)
  return { fullName: cols.fullName!, fullNameAr: cols.fullNameAr, searchName: cols.searchName }
}

/**
 * The same, for the models whose fullName is REQUIRED (Student, Guardian,
 * Employee, User, AdmissionApplication): the caller's required string comes
 * back as the display name.
 */
export function requiredNameColumns(input: NamePartsInput & { fullName: string }): NameColumns & { fullName: string } {
  return nameColumnsOf(input) as NameColumns & { fullName: string }
}

/** Folds a typed search and splits it into the words that must all be found. */
export function searchWords(query: string | null | undefined): string[] {
  const folded = foldName(query)
  return folded ? folded.split(" ").filter(Boolean) : []
}

/**
 * A Prisma where-fragment for the folded search: every word must be found in
 * searchName, in any order. searchName is stored folded (lowercase), and the
 * query is folded the same way, so `contains` answers the same on SQLite and
 * PostgreSQL.
 */
export function searchNameFilter(query: string | null | undefined) {
  const words = searchWords(query)
  if (words.length === 0) return undefined
  return { AND: words.map((w) => ({ searchName: { contains: w } })) }
}

/**
 * A search in a column that holds a number, a code or a phone: as typed, with
 * Arabic digits as 0-9, and in capitals, because PostgreSQL tells "faya-stu"
 * and "FAYA-STU" apart.
 */
export function numberTerms(query: string | null | undefined): { contains: string }[] {
  const typed = String(query ?? "").trim()
  const digits = typed.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) & 0x0f))
  return [...new Set([typed, digits, digits.toUpperCase()])].filter(Boolean).map((contains) => ({ contains }))
}

const COMPOUNDS = new Set(["عبد", "أبو", "أبي", "أبا", "بن", "ابن", "بنت", "ابنة", "آل", "ال", "أم", "ذو", "الدين", "الله"].map(foldName))

/**
 * A cautious PROPOSAL for splitting a full Arabic name into parts, for the
 * edit form. Names with عبد, أبو, بن or آل must not be cut in the wrong
 * place — when in doubt, propose nothing (null). No script fills the parts:
 * staff confirm or correct whatever the form proposes.
 */
export function proposeNameParts(fullNameAr: string | null | undefined): { firstNameAr: string; fatherNameAr: string; grandfatherNameAr: string; familyNameAr: string } | null {
  const s = String(fullNameAr ?? "").replace(/\s+/g, " ").trim()
  if (!s) return null
  const words = s.split(" ")
  if (words.length < 2 || words.length > 4) return null
  // Words that belong to the next one: عبد الله, أبو يوسف, بن حميد, آل سالم.
  // With one of them ANYWHERE in the name the split is unclear.
  if (words.some((w) => COMPOUNDS.has(foldName(w)))) return null
  const [first, ...rest] = words
  const family = rest[rest.length - 1]
  const middle = rest.slice(0, -1)
  if (!first || !family) return null
  return {
    firstNameAr: first,
    fatherNameAr: middle[0] ?? "",
    grandfatherNameAr: middle[1] ?? "",
    familyNameAr: family,
  }
}
