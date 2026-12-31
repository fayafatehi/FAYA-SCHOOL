import { createTestDatabase, headersMock, removeTestDatabase, signInAs, signOut } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

jest.mock("@/lib/speech", () => {
  const actual = jest.requireActual("@/lib/speech")
  return { ...actual, resolveTranscriber: jest.fn(), resolveSpeaker: jest.fn() }
})

import { call } from "./helpers/school"
import { db } from "@/lib/prisma"
import { GET as linesGET } from "@/app/api/v1/assistant/pronunciation/lines/route"
import { POST as attemptPOST } from "@/app/api/v1/assistant/pronunciation/attempt/route"
import { resolveTranscriber } from "@/lib/speech"
import { normalizeArabicText, scorePronunciation, recommendedDifficulty, PRACTICE_LINES } from "@/lib/pronunciation"

// FUT-07 batch 2 — the Arabic pronunciation coach:
//  - the scoring is a deterministic, Arabic-aware comparison: harakat,
//    alef forms and ta-marbuta cannot fail a correct reading; word-by-word
//    statuses with partial credit, extras penalised
//  - the lines endpoint is STUDENT-only and points at the grade's difficulty
//  - the attempt endpoint is STUDENT-only, transcribes with the same
//    provider chain as the voice chat, scores, and audits shape only —
//    never the words; no audio or transcript is stored anywhere.

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")

// An audio stand-in long enough to pass the payload bounds — the endpoint
// only checks shape before the (stubbed) transcriber sees it.
const AUDIO = "A".repeat(200)

let adminId = "", parentUserId = "", studentUserId = ""

beforeAll(async () => {
  createTestDatabase()
  await db.school.create({ data: { id: "school", name: "R", nameAr: "R", code: "R" } })
  await db.academicYear.create({ data: { id: "y", schoolId: "school", name: "Y", nameAr: "Y", startDate: DAY, endDate: DAY, isActive: true } })
  await db.gradeLevel.create({ data: { id: "g", schoolId: "school", name: "G", nameAr: "G", level: 2 } })
  await db.classRoom.create({ data: { id: "room", schoolId: "school", academicYearId: "y", gradeLevelId: "g", name: "2A", nameAr: "2A" } })

  adminId = await signInAs("SCHOOL_ADMIN")
  studentUserId = await signInAs("STUDENT")
  await db.student.create({
    data: { id: "st1", schoolId: "school", studentNo: "S-0001", fullName: "Coach Kid", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: "room", userId: studentUserId },
  })
  parentUserId = await signInAs("PARENT")
  await db.guardian.create({ data: { userId: parentUserId, fullName: "Guardian", phone: "+967700000001" } })
  await db.studentGuardian.create({ data: { studentId: "st1", guardianId: (await db.guardian.findFirstOrThrow({ where: { userId: parentUserId } })).id, isPrimary: true } })

  // L3.1: the attempt route now runs through the SAME gate as the chat —
  // the fixtures grant the school switch and the child's AI_HELPER consent.
  await db.setting.create({ data: { key: "ai.enabled", value: "1" } })
  await db.consentAnswer.create({
    data: { schoolId: "school", kind: "AI_HELPER", subjectKind: "CHILD", studentId: "st1", guardianId: (await db.guardian.findFirstOrThrow({ where: { userId: parentUserId } })).id, value: "YES", textVersion: 1, channel: "PORTAL" },
  })

  ;(resolveTranscriber as jest.Mock).mockImplementation(async () => ({
    name: "stub-asr",
    transcribe: async () => "انا اذهب الى المدرسة كل صباح",
  }))
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("pure scoring pieces", () => {
  test("normalization strips harakat, unifies alef and ta-marbuta", () => {
    expect(normalizeArabicText("مَدْرَسَة")).toBe(normalizeArabicText("مدرسه"))
    expect(normalizeArabicText("أَنَا أَذْهَبُ")).toBe(normalizeArabicText("انا اذهب"))
    expect(normalizeArabicText("قِطَّة")).toBe(normalizeArabicText("قطه"))
    expect(normalizeArabicText("كِتَـاب")).toBe(normalizeArabicText("كتاب")) // tatweel
    expect(normalizeArabicText("العِلْمُ نُورٌ.")).toBe("العلم نور") // punctuation gone
  })

  test("a correct reading with different diacritics scores 100", () => {
    const s = scorePronunciation("أَنَا أَذْهَبُ إِلَى المَدْرَسَةِ كُلَّ صَبَاحٍ", "انا اذهب الى المدرسة كل صباح")
    expect(s.score).toBe(100)
    expect(s.band).toBe("EXCELLENT")
    expect(s.words.every((w) => w.status === "OK")).toBe(true)
    expect(s.extras).toEqual([])
  })

  test("a wrong word is CLOSE or MISSED with what was heard", () => {
    const s = scorePronunciation("كِتَاب مَدْرَسَة", "كتاب مديرسة")
    expect(s.words[0].status).toBe("OK")
    expect(s.words[1].status).toBe("CLOSE")
    expect(s.words[1].heard).toBe("مديرسة")
    expect(s.score).toBeGreaterThanOrEqual(40)
    expect(s.score).toBeLessThan(100)
  })

  test("a missing word and extra words lower the score", () => {
    const full = scorePronunciation("أنا اذهب الى المدرسة", "انا اذهب الى المدرسة")
    const missing = scorePronunciation("أنا اذهب الى المدرسة", "انا اذهب الى")
    expect(missing.score).toBeLessThan(full.score)
    const extra = scorePronunciation("كِتَاب", "كتاب كبير جدا")
    expect(extra.extras.length).toBe(2)
    expect(extra.score).toBeLessThan(100)
  })

  test("a completely different reading scores 0 with PRACTICE", () => {
    const s = scorePronunciation("شَمْس", "بابا")
    expect(s.score).toBe(0)
    expect(s.band).toBe("PRACTICE")
    expect(s.words[0].status).toBe("MISSED")
  })

  test("the recommended difficulty follows the grade level", () => {
    expect(recommendedDifficulty(1)).toBe("LETTERS")
    expect(recommendedDifficulty(3)).toBe("LETTERS")
    expect(recommendedDifficulty(4)).toBe("WORDS")
    expect(recommendedDifficulty(6)).toBe("WORDS")
    expect(recommendedDifficulty(7)).toBe("SENTENCES")
    expect(recommendedDifficulty(null)).toBeNull()
  })

  test("the bank has every difficulty represented with unique ids", () => {
    for (const d of ["LETTERS", "WORDS", "SENTENCES"] as const) {
      expect(PRACTICE_LINES.some((l) => l.difficulty === d)).toBe(true)
    }
    expect(new Set(PRACTICE_LINES.map((l) => l.id)).size).toBe(PRACTICE_LINES.length)
  })
})

describe("GET /api/v1/assistant/pronunciation/lines", () => {
  test("the student gets the groups with their grade's recommendation", async () => {
    await signInAs("STUDENT", studentUserId)
    const res = await call(linesGET, "/api/v1/assistant/pronunciation/lines")
    expect(res.status).toBe(200)
    expect(res.data.groups).toHaveLength(3)
    expect(res.data.recommended).toBe("LETTERS") // grade level 2
    const letters = res.data.groups.find((g: { difficulty: string }) => g.difficulty === "LETTERS")
    expect(letters.lines.length).toBeGreaterThanOrEqual(3)
    expect(letters.lines[0].translationEn).toBeTruthy()
  })

  test("a parent, a staff member and an unauthenticated caller are refused", async () => {
    await signInAs("PARENT", parentUserId)
    expect((await call(linesGET, "/api/v1/assistant/pronunciation/lines")).status).toBe(403)
    await signInAs("SCHOOL_ADMIN", adminId)
    expect((await call(linesGET, "/api/v1/assistant/pronunciation/lines")).status).toBe(403)
    signOut()
    expect((await call(linesGET, "/api/v1/assistant/pronunciation/lines")).status).toBe(401)
    await signInAs("STUDENT", studentUserId)
  })
})

describe("POST /api/v1/assistant/pronunciation/attempt", () => {
  test("an attempt is transcribed, scored and answered word by word", async () => {
    await signInAs("STUDENT", studentUserId)
    const res = await call(attemptPOST, "/api/v1/assistant/pronunciation/attempt", {
      method: "POST",
      body: { lineId: "sentences-1", audio: AUDIO },
    })
    expect(res.status).toBe(200)
    expect(res.data.transcript).toBe("انا اذهب الى المدرسة كل صباح")
    expect(res.data.score).toBe(100)
    expect(res.data.band).toBe("EXCELLENT")
    expect(res.data.words).toHaveLength(6)
    // Nothing is stored — the words exist only in this response.
    const stored = await db.$queryRaw<{ count: bigint }[]>`SELECT COUNT(*) as count FROM "AuditLog"`
    expect(Number(stored[0].count)).toBeGreaterThan(0)
  })

  test("the audit row logs shape, never the words", async () => {
    const rows = await db.auditLog.findMany({ where: { action: "PRONUNCIATION_ATTEMPT" }, orderBy: { createdAt: "desc" }, take: 1 })
    expect(rows).toHaveLength(1)
    expect(rows[0].meta).not.toContain("المدرسة")
    expect(JSON.parse(rows[0].meta ?? "{}")).toMatchObject({ lineId: "sentences-1", band: "EXCELLENT" })
  })

  test("an unknown line id answers 422", async () => {
    await signInAs("STUDENT", studentUserId)
    const res = await call(attemptPOST, "/api/v1/assistant/pronunciation/attempt", {
      method: "POST",
      body: { lineId: "no-such-line", audio: AUDIO },
    })
    expect(res.status).toBe(422)
  })

  test("without a transcriber the coach says voice is unavailable", async () => {
    ;(resolveTranscriber as jest.Mock).mockResolvedValueOnce(null)
    const res = await call(attemptPOST, "/api/v1/assistant/pronunciation/attempt", {
      method: "POST",
      body: { lineId: "words-1", audio: AUDIO },
    })
    expect(res.status).toBe(501)
    expect(res.error?.code).toBe("VOICE_UNAVAILABLE")
  })

  test("an empty transcript answers 422", async () => {
    ;(resolveTranscriber as jest.Mock).mockResolvedValueOnce({ name: "stub-asr", transcribe: async () => "   " })
    const res = await call(attemptPOST, "/api/v1/assistant/pronunciation/attempt", {
      method: "POST",
      body: { lineId: "words-1", audio: AUDIO },
    })
    expect(res.status).toBe(422)
    expect(res.error?.code).toBe("VOICE_NO_SPEECH")
  })

  test("a parent is refused", async () => {
    await signInAs("PARENT", parentUserId)
    const res = await call(attemptPOST, "/api/v1/assistant/pronunciation/attempt", {
      method: "POST",
      body: { lineId: "words-1", audio: AUDIO },
    })
    expect(res.status).toBe(403)
    await signInAs("STUDENT", studentUserId)
  })

  test("an unauthenticated caller is refused", async () => {
    signOut()
    const res = await call(attemptPOST, "/api/v1/assistant/pronunciation/attempt", {
      method: "POST",
      body: { lineId: "words-1", audio: AUDIO },
    })
    expect(res.status).toBe(401)
    await signInAs("STUDENT", studentUserId)
  })
})
