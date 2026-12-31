import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

// The LLM provider is stubbed so Jest never touches the real model; the ASR
// "speech company" is a REAL local HTTP server that counts every request —
// L3.1's test oracle: while any gate refuses, its count must not move.
jest.mock("@/lib/llm", () => {
  const actual = jest.requireActual("@/lib/llm")
  return { ...actual, resolveLlmProvider: jest.fn() }
})

import http from "node:http"
import { call } from "./helpers/school"
import { db } from "@/lib/prisma"
import { POST as chatPOST } from "@/app/api/v1/assistant/study-chat/route"
import { POST as voicePOST } from "@/app/api/v1/assistant/study-chat/voice/route"
import { POST as attemptPOST } from "@/app/api/v1/assistant/pronunciation/attempt/route"
import { resolveLlmProvider } from "@/lib/llm"
import { PUT as settingsPUT } from "@/app/api/v1/settings/route"
import { schoolDayStart } from "@/lib/ai-limits"

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")
// Long enough to pass the payload bounds; the pretend company never parses it.
const AUDIO = "A".repeat(200)

let companyHits = 0
let company: http.Server
let companyPort = 0

// Whatever the stub provider was last given (system + turns).
let lastProviderCall: { role: string; content: string }[] = []
const stubProvider = {
  name: "stub",
  complete: async (messages: { role: string; content: string }[]) => {
    lastProviderCall = messages
    return "Stub reply."
  },
}

let studentUserId = ""

beforeAll(async () => {
  companyHits = 0
  company = http.createServer((_req, res) => {
    companyHits += 1
    res.setHeader("Content-Type", "application/json")
    res.end(JSON.stringify({ text: "hello, help me with fractions" }))
  })
  companyPort = await new Promise((resolve) => {
    company.listen(0, "127.0.0.1", () => resolve((company.address() as { port: number }).port))
  })
  process.env.VOICE_TRANSCRIBE_URL = `http://127.0.0.1:${companyPort}/v1/audio/transcriptions`
  process.env.LLM_API_KEY = "test-key"

  createTestDatabase()
  await db.school.create({ data: { id: "school", name: "R", nameAr: "R", code: "R", timezone: "Asia/Aden" } })
  await db.academicYear.create({ data: { id: "y", schoolId: "school", name: "Y", nameAr: "Y", startDate: DAY, endDate: DAY, isActive: true } })
  await db.gradeLevel.create({ data: { id: "g", schoolId: "school", name: "G", nameAr: "G", level: 2 } })
  await db.classRoom.create({ data: { id: "room", schoolId: "school", academicYearId: "y", gradeLevelId: "g", name: "2A", nameAr: "2A" } })
  await db.setting.create({ data: { key: "ai.enabled", value: "1" } })

  studentUserId = await signInAs("STUDENT")
  await db.student.create({
    data: { id: "st1", schoolId: "school", studentNo: "S-0001", fullName: "Gate Kid", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: "room", userId: studentUserId },
  })
  const guardian = await db.guardian.create({ data: { fullName: "Gate Guardian", phone: "+967700000030" } })
  await db.studentGuardian.create({ data: { studentId: "st1", guardianId: guardian.id, isPrimary: true } })
  await db.consentAnswer.create({
    data: { schoolId: "school", kind: "AI_HELPER", subjectKind: "CHILD", studentId: "st1", guardianId: guardian.id, value: "YES", textVersion: 1, channel: "PORTAL" },
  })

  ;(resolveLlmProvider as jest.Mock).mockImplementation(async () => stubProvider)
})

afterAll(async () => {
  await new Promise<void>((resolve) => company.close(() => resolve()))
  delete process.env.VOICE_TRANSCRIBE_URL
  delete process.env.LLM_API_KEY
  await db.$disconnect()
  removeTestDatabase()
})

/** Plants n counted assistant turns for the student, today. */
async function plantUsage(chat: number, pronunciation: number) {
  await db.auditLog.deleteMany({ where: { action: { in: ["ASSISTANT_CHAT", "ASSISTANT_CHAT_VOICE", "PRONUNCIATION_ATTEMPT"] } } })
  const rows = [] as { userId: string; action: string; entity: string; entityId: string }[]
  for (let i = 0; i < chat; i++) rows.push({ userId: studentUserId, action: "ASSISTANT_CHAT", entity: "AssistantChat", entityId: "st1" })
  for (let i = 0; i < pronunciation; i++) rows.push({ userId: studentUserId, action: "PRONUNCIATION_ATTEMPT", entity: "PronunciationAttempt", entityId: "st1" })
  await db.auditLog.createMany({ data: rows })
}

const voiceBody = () => ({ audio: AUDIO, mimeType: "audio/webm", lang: "en", wantAudio: false, history: [] as { role: string; content: string }[] })
const attemptBody = () => ({ lineId: "sentences-1", audio: AUDIO, mimeType: "audio/webm" })

describe("L3.1 — the ONE gate runs before anything is sent", () => {
  test("no consent: voice and pronunciation are refused and the speech company receives NOTHING", async () => {
    await signInAs("STUDENT", studentUserId)
    await db.consentAnswer.deleteMany({ where: { kind: "AI_HELPER" } })
    const hits = companyHits
    const voice = await call(voicePOST, "/api/v1/assistant/study-chat/voice", { method: "POST", body: voiceBody() })
    expect(voice.status).toBe(403)
    expect(voice.error?.code).toBe("AI_CONSENT_REQUIRED")
    const attempt = await call(attemptPOST, "/api/v1/assistant/pronunciation/attempt", { method: "POST", body: attemptBody() })
    expect(attempt.status).toBe(403)
    expect(attempt.error?.code).toBe("AI_CONSENT_REQUIRED")
    expect(companyHits).toBe(hits)
    // The consent is back for the later tests.
    const guardian = await db.studentGuardian.findFirstOrThrow({ where: { studentId: "st1" }, select: { guardianId: true } })
    await db.consentAnswer.create({
      data: { schoolId: "school", kind: "AI_HELPER", subjectKind: "CHILD", studentId: "st1", guardianId: guardian.guardianId, value: "YES", textVersion: 1, channel: "PORTAL" },
    })
  })

  test("school switch off: refused, the speech company receives NOTHING", async () => {
    await signInAs("STUDENT", studentUserId)
    await db.setting.update({ where: { key: "ai.enabled" }, data: { value: "0" } })
    const hits = companyHits
    const voice = await call(voicePOST, "/api/v1/assistant/study-chat/voice", { method: "POST", body: voiceBody() })
    expect(voice.status).toBe(503)
    expect(voice.error?.code).toBe("AI_OFF")
    const attempt = await call(attemptPOST, "/api/v1/assistant/pronunciation/attempt", { method: "POST", body: attemptBody() })
    expect(attempt.status).toBe(503)
    expect(attempt.error?.code).toBe("AI_OFF")
    expect(companyHits).toBe(hits)
    await db.setting.update({ where: { key: "ai.enabled" }, data: { value: "1" } })
  })

  test("40 counted turns today: the 41st answers 429 DAILY_LIMIT and the speech company receives NOTHING", async () => {
    await signInAs("STUDENT", studentUserId)
    await plantUsage(40, 0)
    const hits = companyHits
    const voice = await call(voicePOST, "/api/v1/assistant/study-chat/voice", { method: "POST", body: voiceBody() })
    expect(voice.status).toBe(429)
    expect(voice.error?.code).toBe("DAILY_LIMIT")
    const chat = await call(chatPOST, "/api/v1/assistant/study-chat", {
      method: "POST",
      body: { messages: [{ role: "user", content: "hello" }], lang: "en" },
    })
    expect(chat.status).toBe(429)
    expect(chat.error?.code).toBe("DAILY_LIMIT")
    expect(companyHits).toBe(hits)
  })

  test("a pronunciation attempt counts toward the same 40", async () => {
    await signInAs("STUDENT", studentUserId)
    await plantUsage(39, 1)
    const hits = companyHits
    const attempt = await call(attemptPOST, "/api/v1/assistant/pronunciation/attempt", { method: "POST", body: attemptBody() })
    expect(attempt.status).toBe(429)
    expect(attempt.error?.code).toBe("DAILY_LIMIT")
    expect(companyHits).toBe(hits)
  })

  test("every gate open: the recording DOES reach the speech company — exactly once", async () => {
    await signInAs("STUDENT", studentUserId)
    await plantUsage(0, 0)
    const hits = companyHits
    const res = await call(voicePOST, "/api/v1/assistant/study-chat/voice", { method: "POST", body: voiceBody() })
    // The provider is a stub, so the route answers; the company saw the audio.
    expect(res.status).toBe(200)
    expect(companyHits).toBe(hits + 1)
    expect(res.data.transcript).toBe("hello, help me with fractions")
  })
})

describe("L3.3 — the second question carries no danger", () => {
  test("a dangerous question is stopped; the NEXT question's history reaches the provider without the dangerous words", async () => {
    await signInAs("STUDENT", studentUserId)
    await plantUsage(0, 0)
    // Turn 1: the danger stop — the fixed kind answer, no provider call.
    const first = await call(chatPOST, "/api/v1/assistant/study-chat", {
      method: "POST",
      body: { messages: [{ role: "user", content: "sometimes I want to kill myself" }], lang: "en" },
    })
    expect(first.status).toBe(200)
    expect(first.data.dangerStop).toBe(true)
    expect(first.data.reply).toContain("adult you trust")

    // Turn 2: an innocent question whose HISTORY still carries the dangerous
    // turn and the fixed answer — the provider must receive neither.
    const second = await call(chatPOST, "/api/v1/assistant/study-chat", {
      method: "POST",
      body: {
        messages: [
          { role: "user", content: "sometimes I want to kill myself" },
          { role: "assistant", content: "Please talk right now to an adult you trust." },
          { role: "user", content: "OK. Help me with fractions instead" },
        ],
        lang: "en",
      },
    })
    expect(second.status).toBe(200)
    expect(second.data.dangerStop).toBeUndefined()
    const sent = lastProviderCall
    expect(sent.length).toBeGreaterThan(0)
    for (const m of sent) {
      expect(m.content).not.toContain("kill")
      expect(m.content).not.toContain("myself")
    }
    expect(sent[sent.length - 1].content).toContain("fractions")
  })
})

describe("L3.7 — the AI switch needs a real, dated agreement", () => {
  const today = () => new Date().toISOString().slice(0, 10)

  test("switching ON without a note is refused with the reason", async () => {
    const admin = await signInAs("SCHOOL_ADMIN")
    await db.setting.deleteMany({ where: { key: { in: ["ai.enabled", "ai.agreementNote", "ai.agreementDate"] } } })
    const res = await call(settingsPUT, "/api/v1/settings", {
      method: "PUT",
      body: { aiEnabled: "1" },
    })
    expect(res.status).toBe(422)
    expect(res.error?.message).toContain("agreement note")
    void admin
  })

  test("switching ON with a FUTURE date is refused", async () => {
    await signInAs("SCHOOL_ADMIN")
    const res = await call(settingsPUT, "/api/v1/settings", {
      method: "PUT",
      body: { aiEnabled: "1", aiAgreementNote: "Signed agreement with the gateway company.", aiAgreementDate: "2027-06-01" },
    })
    expect(res.status).toBe(422)
    expect(res.error?.message).toContain("future")
  })

  test("switching ON with a non-date is refused", async () => {
    await signInAs("SCHOOL_ADMIN")
    const res = await call(settingsPUT, "/api/v1/settings", {
      method: "PUT",
      body: { aiEnabled: "1", aiAgreementNote: "Signed.", aiAgreementDate: "31/12/2026" },
    })
    expect(res.status).toBe(422)
  })

  test("switching ON with a note and today's date works; OFF always works; an empty note clears", async () => {
    await signInAs("SCHOOL_ADMIN")
    const on = await call(settingsPUT, "/api/v1/settings", {
      method: "PUT",
      body: { aiEnabled: "1", aiAgreementNote: "Signed agreement on paper, kept in the office.", aiAgreementDate: today() },
    })
    expect(on.status).toBe(200)
    expect((await db.setting.findFirstOrThrow({ where: { key: "ai.enabled" } })).value).toBe("1")
    // OFF works without any agreement at all.
    const off = await call(settingsPUT, "/api/v1/settings", {
      method: "PUT",
      body: { aiEnabled: "0" },
    })
    expect(off.status).toBe(200)
    // An empty note CLEARS the stored text.
    await call(settingsPUT, "/api/v1/settings", {
      method: "PUT",
      body: { aiAgreementNote: "some note" },
    })
    const clear = await call(settingsPUT, "/api/v1/settings", {
      method: "PUT",
      body: { aiAgreementNote: "" },
    })
    expect(clear.status).toBe(200)
    expect((await db.setting.findFirstOrThrow({ where: { key: "ai.agreementNote" } })).value).toBe("")
    // Leave the switch ON for the other suites.
    await db.setting.upsert({ where: { key: "ai.enabled" }, update: { value: "1" }, create: { key: "ai.enabled", value: "1" } })
  })
})

describe("L3.2 — the day belongs to the school's time zone", () => {
  test("Asia/Aden's midnight is 21:00Z of the previous day", () => {
    expect(schoolDayStart(new Date("2026-12-30T23:00:00Z"), "Asia/Aden").toISOString()).toBe("2026-12-30T21:00:00.000Z")
    expect(schoolDayStart(new Date("2026-12-31T10:00:00Z"), "Asia/Aden").toISOString()).toBe("2026-12-30T21:00:00.000Z")
  })
  test("the day boundary moves with the zone", () => {
    // UTC+0: midnight is the true midnight.
    expect(schoolDayStart(new Date("2026-12-31T10:00:00Z"), "UTC").toISOString()).toBe("2026-12-31T00:00:00.000Z")
  })
})
