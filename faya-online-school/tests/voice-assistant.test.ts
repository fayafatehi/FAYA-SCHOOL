import { createTestDatabase, headersMock, removeTestDatabase, signInAs, signOut } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

// Speech and LLM providers are stubbed so Jest never touches the network;
// the pure parts (speechInputCap) stay the real implementations.
jest.mock("@/lib/speech", () => {
  const actual = jest.requireActual("@/lib/speech")
  return { ...actual, resolveTranscriber: jest.fn(), resolveSpeaker: jest.fn() }
})
jest.mock("@/lib/llm", () => {
  const actual = jest.requireActual("@/lib/llm")
  return { ...actual, resolveLlmProvider: jest.fn() }
})

import { call } from "./helpers/school"
import { db } from "@/lib/prisma"
import { POST as voicePOST } from "@/app/api/v1/assistant/study-chat/voice/route"
import { POST as chatPOST } from "@/app/api/v1/assistant/study-chat/route"
import { GET as coachGET } from "@/app/api/v1/assistant/study-coach/route"
import { speechInputCap, resolveTranscriber, resolveSpeaker } from "@/lib/speech"
import { resolveLlmProvider, type LlmProvider } from "@/lib/llm"

// FUT-07 batch 1 — the voice round trip:
//  - the recording is transcribed, answered through the SAME guardrailed
//    pipeline as the text chat, and optionally spoken back
//  - STUDENT only, rate-limited, and the audit row logs shape (providers,
//    language, transcript length) never the spoken words
//  - no transcriber → 501, no speech heard → 422, text chat unaffected.

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")

const stubTranscriber = { name: "stub-asr", transcribe: async () => "what is photosynthesis" }
const stubSpeaker = { name: "stub-tts", speak: async () => Buffer.from("wavspeak").toString("base64") }
const stubLlm: LlmProvider = { name: "stub-llm", complete: async () => "Stub spoken-style answer." }

const AUDIO = Buffer.from("fake-audio-bytes-for-the-request".repeat(4)).toString("base64")

let studentUserId: string
let parentUserId: string
let rateUserId: string

beforeAll(async () => {
  createTestDatabase()
  ;(resolveTranscriber as jest.Mock).mockImplementation(async () => stubTranscriber)
  ;(resolveSpeaker as jest.Mock).mockImplementation(async () => stubSpeaker)
  ;(resolveLlmProvider as jest.Mock).mockImplementation(async () => stubLlm)
  await db.school.create({ data: { id: "school", name: "R", nameAr: "R", code: "R" } })
  await db.academicYear.create({ data: { id: "y", schoolId: "school", name: "Y", nameAr: "Y", startDate: DAY, endDate: DAY, isActive: true } })
  await db.term.create({ data: { id: "t", academicYearId: "y", name: "T", nameAr: "T", startDate: DAY, endDate: DAY, isActive: true } })
  await db.gradeLevel.create({ data: { id: "g", schoolId: "school", name: "G", nameAr: "G", level: 1 } })
  await db.classRoom.create({ data: { id: "room", schoolId: "school", academicYearId: "y", gradeLevelId: "g", name: "1A", nameAr: "1A" } })
  studentUserId = await signInAs("STUDENT")
  await db.student.create({
    data: { id: "st1", schoolId: "school", studentNo: "S-0001", fullName: "Voice Kid", fullNameAr: "طفل الصوت", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: "room", userId: studentUserId },
  })
  // K6.3: the AI helper gates — the school switch on and the child's consent.
  await db.setting.create({ data: { key: "ai.enabled", value: "1" } })
  const aiGuardian = await db.guardian.create({ data: { fullName: "Voice Guardian", phone: "+967700000010" } })
  await db.studentGuardian.create({ data: { studentId: "st1", guardianId: aiGuardian.id, isPrimary: true } })
  await db.consentAnswer.create({
    data: { schoolId: "school", kind: "AI_HELPER", subjectKind: "CHILD", studentId: "st1", guardianId: aiGuardian.id, value: "YES", textVersion: 1, channel: "PORTAL" },
  })
  parentUserId = await signInAs("PARENT")
  rateUserId = await signInAs("STUDENT")
  await db.student.create({
    data: { id: "st2", schoolId: "school", studentNo: "S-0002", fullName: "Rate Kid", fullNameAr: "طفل الحد", gender: "FEMALE", dateOfBirth: DAY, currentClassRoomId: "room", userId: rateUserId },
  })
  const waGuardian = await db.guardian.create({ data: { fullName: "Rate Guardian", phone: "+967700000011" } })
  await db.studentGuardian.create({ data: { studentId: "st2", guardianId: waGuardian.id, isPrimary: true } })
  await db.consentAnswer.create({
    data: { schoolId: "school", kind: "AI_HELPER", subjectKind: "CHILD", studentId: "st2", guardianId: waGuardian.id, value: "YES", textVersion: 1, channel: "PORTAL" },
  })
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("speechInputCap (pure)", () => {
  test("short text passes through whole", () => {
    expect(speechInputCap("hello")).toBe("hello")
  })
  test("long text is capped at the provider limit", () => {
    expect(speechInputCap("x".repeat(1500))).toHaveLength(1000)
  })
})

describe("POST /api/v1/assistant/study-chat/voice", () => {
  const voiceBody = (over: Record<string, unknown> = {}) => ({ audio: AUDIO, lang: "en", ...over })

  test("answers a spoken question end to end, with audio", async () => {
    await signInAs("STUDENT", studentUserId)
    const res = await call(voicePOST, "/api/v1/assistant/study-chat/voice", { method: "POST", body: voiceBody({ wantAudio: true }) })
    expect(res.status).toBe(200)
    expect(res.data.transcript).toBe("what is photosynthesis")
    expect(res.data.reply).toBe("Stub spoken-style answer.")
    expect(res.data.provider).toBe("stub-llm")
    expect(res.data.audio?.mimeType).toBe("audio/wav")
    expect(res.data.audio?.data.length).toBeGreaterThan(0)
  })

  test("without wantAudio no audio comes back", async () => {
    await signInAs("STUDENT", studentUserId)
    const res = await call(voicePOST, "/api/v1/assistant/study-chat/voice", { method: "POST", body: voiceBody() })
    expect(res.status).toBe(200)
    expect(res.data.audio).toBeUndefined()
  })

  test("a missing TTS provider still answers with text", async () => {
    await signInAs("STUDENT", studentUserId)
    ;(resolveSpeaker as jest.Mock).mockResolvedValueOnce(null)
    const res = await call(voicePOST, "/api/v1/assistant/study-chat/voice", { method: "POST", body: voiceBody({ wantAudio: true }) })
    expect(res.status).toBe(200)
    expect(res.data.audio).toBeUndefined()
    expect(res.data.reply).toBeTruthy()
  })

  test("the audit row logs shape and never the spoken words", async () => {
    await signInAs("STUDENT", studentUserId)
    const res = await call(voicePOST, "/api/v1/assistant/study-chat/voice", { method: "POST", body: voiceBody() })
    expect(res.status).toBe(200)
    const row = await db.auditLog.findFirst({ where: { action: "ASSISTANT_CHAT_VOICE" }, orderBy: { createdAt: "desc" } })
    expect(row).not.toBeNull()
    const meta = JSON.parse(row!.meta as string) as { transcriber: string; lang: string; transcriptChars: number; hasAudio: boolean }
    expect(meta.transcriber).toBe("stub-asr")
    expect(meta.lang).toBe("en")
    expect(meta.transcriptChars).toBe("what is photosynthesis".length)
    expect(meta.hasAudio).toBe(false)
    expect(row!.meta).not.toContain("photosynthesis")
  })

  test("an empty transcript answers 422 VOICE_NO_SPEECH", async () => {
    await signInAs("STUDENT", studentUserId)
    ;(resolveTranscriber as jest.Mock).mockResolvedValueOnce({ name: "stub-asr", transcribe: async () => "   " })
    const res = await call(voicePOST, "/api/v1/assistant/study-chat/voice", { method: "POST", body: voiceBody() })
    expect(res.status).toBe(422)
    expect(res.error?.code).toBe("VOICE_NO_SPEECH")
  })

  test("without a transcriber the feature answers 501", async () => {
    await signInAs("STUDENT", studentUserId)
    ;(resolveTranscriber as jest.Mock).mockResolvedValueOnce(null)
    const res = await call(voicePOST, "/api/v1/assistant/study-chat/voice", { method: "POST", body: voiceBody() })
    expect(res.status).toBe(501)
    expect(res.error?.code).toBe("VOICE_UNAVAILABLE")
  })

  test("tiny audio payloads are refused", async () => {
    await signInAs("STUDENT", studentUserId)
    const res = await call(voicePOST, "/api/v1/assistant/study-chat/voice", { method: "POST", body: voiceBody({ audio: "abc" }) })
    expect(res.status).toBe(422)
  })

  test("refuses a parent", async () => {
    await signInAs("PARENT", parentUserId)
    const res = await call(voicePOST, "/api/v1/assistant/study-chat/voice", { method: "POST", body: voiceBody() })
    expect(res.status).toBe(403)
  })

  test("refuses an unauthenticated caller", async () => {
    signOut()
    const res = await call(voicePOST, "/api/v1/assistant/study-chat/voice", { method: "POST", body: voiceBody() })
    expect(res.status).toBe(401)
    await signInAs("STUDENT", studentUserId)
  })

  test("the coach payload reports the voice flag", async () => {
    await signInAs("STUDENT", studentUserId)
    const res = await call(coachGET, "/api/v1/assistant/study-coach")
    expect(res.status).toBe(200)
    expect(res.data.voiceEnabled).toBe(true)
    expect(res.data.chatEnabled).toBe(true)
  })

  test("the text chat still answers after the shared-pipeline refactor", async () => {
    await signInAs("STUDENT", studentUserId)
    const res = await call(chatPOST, "/api/v1/assistant/study-chat", {
      method: "POST",
      body: { messages: [{ role: "user", content: "hello" }], lang: "en" },
    })
    expect(res.status).toBe(200)
    expect(res.data.reply).toBe("Stub spoken-style answer.")
  })

  test("rate limits the sixteenth voice question in a minute", async () => {
    await signInAs("STUDENT", rateUserId)
    let last = 0
    for (let i = 0; i < 16; i++) {
      const res = await call(voicePOST, "/api/v1/assistant/study-chat/voice", { method: "POST", body: voiceBody() })
      last = res.status
      if (res.status === 429) {
        expect(res.error?.code).toBe("RATE_LIMITED")
        break
      }
    }
    expect(last).toBe(429)
  })
})
