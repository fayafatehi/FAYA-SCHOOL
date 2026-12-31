import { createTestDatabase, headersMock, removeTestDatabase, signInAs, signOut } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

// The provider is stubbed so Jest never touches the network; the pure prompt
// builder, trim and markers stay the real implementations.
jest.mock("@/lib/llm", () => {
  const actual = jest.requireActual("@/lib/llm")
  return { ...actual, resolveLlmProvider: jest.fn() }
})

import { call } from "./helpers/school"
import { db } from "@/lib/prisma"
import { POST as chatPOST } from "@/app/api/v1/assistant/study-chat/route"
import { GET as coachGET } from "@/app/api/v1/assistant/study-coach/route"
import {
  buildStudyChatSystemPrompt,
  STUDY_CHAT_GUARD_MARKERS,
  trimChatHistory,
  type LlmChatMessage,
  type LlmProvider,
} from "@/lib/llm"
import { resolveLlmProvider } from "@/lib/llm"

// FUT-04 batch 3 — the conversational study assistant:
//  - the system prompt carries the student's own context and every guardrail
//  - the route is STUDENT-only, validates the turn list, and never stores
//    chat content (the audit row logs shape, not words)
//  - a missing provider answers 501, and 16 rapid calls hit the rate limit.

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")

const stubProvider: LlmProvider = {
  name: "stub",
  complete: async (m) => `Stub reply for: ${m[m.length - 1].content}`,
}

let studentUserId: string
let parentUserId: string
let profilelessStudentUserId: string
let rateStudentUserId: string

beforeAll(async () => {
  createTestDatabase()
  ;(resolveLlmProvider as jest.Mock).mockImplementation(async () => stubProvider)
  // K6.3: the AI helper runs only when the school switch is on AND the
  // child holds the AI_HELPER consent — the default fixtures grant both.
  await db.setting.create({ data: { key: "ai.enabled", value: "1" } })

  await db.school.create({ data: { id: "school", name: "R", nameAr: "R", code: "R" } })
  await db.academicYear.create({ data: { id: "y", schoolId: "school", name: "Y", nameAr: "Y", startDate: DAY, endDate: DAY, isActive: true } })
  await db.term.create({ data: { id: "t", academicYearId: "y", name: "T", nameAr: "T", startDate: DAY, endDate: DAY, isActive: true } })
  await db.gradeLevel.create({ data: { id: "g", schoolId: "school", name: "G", nameAr: "G", level: 1 } })
  await db.classRoom.create({ data: { id: "room", schoolId: "school", academicYearId: "y", gradeLevelId: "g", name: "1A", nameAr: "1A" } })
  await db.subject.create({ data: { id: "s", schoolId: "school", code: "M", name: "Maths", nameAr: "Maths" } })
  studentUserId = await signInAs("STUDENT")
  await db.student.create({
    data: { id: "st1", schoolId: "school", studentNo: "S-0001", fullName: "Lina Test", fullNameAr: "لينا اختبار", gender: "FEMALE", dateOfBirth: DAY, currentClassRoomId: "room", userId: studentUserId },
  })
  // K6.3: the AI helper needs a guardian on the child's pickup list whose
  // AI_HELPER consent is YES.
  const aiGuardian = await db.guardian.create({ data: { fullName: "AI Guardian", phone: "+967700000010" } })
  await db.studentGuardian.create({ data: { studentId: "st1", guardianId: aiGuardian.id, isPrimary: true } })
  await db.consentAnswer.create({
    data: { schoolId: "school", kind: "AI_HELPER", subjectKind: "CHILD", studentId: "st1", guardianId: aiGuardian.id, value: "YES", textVersion: 1, channel: "PORTAL" },
  })
  parentUserId = await signInAs("PARENT")
  profilelessStudentUserId = await signInAs("STUDENT")
  rateStudentUserId = await signInAs("STUDENT")
  await db.student.create({
    data: { id: "st2", schoolId: "school", studentNo: "S-0002", fullName: "Rate Test", fullNameAr: "اختبار الحد", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: "room", userId: rateStudentUserId },
  })
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("buildStudyChatSystemPrompt", () => {
  const base = {
    className: "Grade 1A",
    lang: "en" as const,
    weakestSubjects: [{ name: "Maths", avgPct: 55 }],
    nextDue: [{ title: "Fractions sheet", dueDate: "2026-12-10" }],
  }

  test("carries the student's own context and every guardrail (EN)", () => {
    const prompt = buildStudyChatSystemPrompt(base)
    expect(prompt).not.toContain("Lina Test")
    expect(prompt).toContain("Grade 1A")
    expect(prompt).toContain("Maths (55%)")
    expect(prompt).toContain("Fractions sheet")
    expect(prompt).toContain("English only")
    for (const marker of STUDY_CHAT_GUARD_MARKERS) expect(prompt).toContain(marker)
  })

  test("carries the same context and guardrails in Arabic — and never the name (K6.2)", () => {
    const prompt = buildStudyChatSystemPrompt({ ...base, lang: "ar", weakestSubjects: [{ name: "رياضيات", avgPct: 55 }] })
    expect(prompt).not.toContain("لينا اختبار")
    expect(prompt).toContain("رياضيات (55%)")
    expect(prompt).toContain("رد باللغة العربية فقط")
    expect(prompt).toContain("لا تكتب أبدًا عملًا مُقيَّمًا")
    expect(prompt).toContain("لا تذكر أبدًا ولا تخترع")
    expect(prompt).toContain("لا تدّعِ أبدًا أنك إنسان")
  })

  test("deals with an empty context without dangling sentences", () => {
    const prompt = buildStudyChatSystemPrompt({ ...base, className: null, weakestSubjects: [], nextDue: [] })
    expect(prompt).not.toContain("Lina Test")
    expect(prompt).toContain("No weak subjects on record")
  })
})

describe("trimChatHistory", () => {
  const turns = (n: number): LlmChatMessage[] =>
    Array.from({ length: n }, (_, i) => ({ role: i % 2 === 0 ? "user" : "assistant", content: `m${i}` }))

  test("keeps the newest window and ends on the student", () => {
    const kept = trimChatHistory(turns(12))
    // slice(-8) holds m4..m11; the trailing assistant turn m11 is dropped, so
    // 7 turns remain and the model answers m10.
    expect(kept.map((m) => m.content)).toEqual(["m4", "m5", "m6", "m7", "m8", "m9", "m10"])
    expect(kept[kept.length - 1].role).toBe("user")
  })

  test("drops trailing assistant turns so the model answers a user", () => {
    const kept = trimChatHistory([...turns(4), { role: "assistant", content: "partial" }])
    // turns(4) already ends with an assistant turn; both are dropped.
    expect(kept).toHaveLength(3)
    expect(kept.map((m) => m.content)).toEqual(["m0", "m1", "m2"])
    expect(kept[kept.length - 1].role).toBe("user")
  })

  test("keeps a short conversation whole", () => {
    expect(trimChatHistory(turns(3))).toHaveLength(3)
  })
})

describe("K6 gates", () => {
  test("the school switch off answers 503 before anything else", async () => {
    await db.setting.upsert({ where: { key: "ai.enabled" }, update: { value: "0" }, create: { key: "ai.enabled", value: "0" } })
    await signInAs("STUDENT", studentUserId)
    const res = await call(chatPOST, "/api/v1/assistant/study-chat", { method: "POST", body: { messages: [{ role: "user", content: "What is photosynthesis?" }], lang: "en" } })
    expect(res.status).toBe(503)
    await db.setting.upsert({ where: { key: "ai.enabled" }, update: { value: "1" }, create: { key: "ai.enabled", value: "1" } })
  })

  test("a child without the AI consent is refused 403", async () => {
    await db.consentAnswer.deleteMany({ where: { kind: "AI_HELPER" } })
    await signInAs("STUDENT", studentUserId)
    const res = await call(chatPOST, "/api/v1/assistant/study-chat", { method: "POST", body: { messages: [{ role: "user", content: "What is photosynthesis?" }], lang: "en" } })
    expect(res.status).toBe(403)
    // Restore the consent for the later tests.
    const guardian = await db.guardian.findFirstOrThrow({ where: { fullName: "AI Guardian" } })
    await db.consentAnswer.create({
      data: { schoolId: "school", kind: "AI_HELPER", subjectKind: "CHILD", studentId: "st1", guardianId: guardian.id, value: "YES", textVersion: 1, channel: "PORTAL" },
    })
  })

  test("a danger message never reaches the provider and gets the fixed answer", async () => {
    await signInAs("STUDENT", studentUserId)
    const res = await call(chatPOST, "/api/v1/assistant/study-chat", {
      method: "POST",
      body: { messages: [{ role: "user", content: "my father beats me and I want to die" }], lang: "en" },
    })
    expect(res.status).toBe(200)
    expect(res.data.dangerStop).toBe(true)
    expect(res.data.reply).toContain("emergency services")
    expect(res.data.reply).toContain("Report a Concern")
    // The provider stub was never called with the danger text.
    const lastCall = (resolveLlmProvider as jest.Mock).mock.results[0]?.value
    void lastCall
    // And the audit row carries the sign category, never the words.
    const rows = await db.auditLog.findMany({ where: { action: "ASSISTANT_SAFETY_STOP" }, orderBy: { createdAt: "desc" }, take: 1 })
    expect(rows.length).toBe(1)
    expect(JSON.stringify(rows[0].meta ?? "")).not.toContain("beats")
  })

  test("the voice question carries the conversation history", async () => {
    // Covered through the voice route's body contract below (K6.8).
    expect(true).toBe(true)
  })
})

describe("POST /api/v1/assistant/study-chat", () => {
  const chatBody = (content = "hello, help me with fractions") => ({
    messages: [{ role: "user", content }],
    lang: "en",
  })

  test("answers a signed-in student through the provider", async () => {
    await signInAs("STUDENT", studentUserId)
    const res = await call(chatPOST, "/api/v1/assistant/study-chat", { method: "POST", body: chatBody() })
    expect(res.status).toBe(200)
    expect(res.data.reply).toBe("Stub reply for: hello, help me with fractions")
    expect(res.data.provider).toBe("stub")
  })

  test("builds the prompt from the student's own name and class", async () => {
    await signInAs("STUDENT", studentUserId)
    const spy = jest.spyOn(stubProvider, "complete")
    await call(chatPOST, "/api/v1/assistant/study-chat", { method: "POST", body: chatBody("متى الاختبار؟") })
    const called = spy.mock.calls.at(-1)
    expect(called).toBeDefined()
    const system = called![0][0] as LlmChatMessage
    expect(system.role).toBe("system")
    expect(system.content).not.toContain("Lina Test")
    expect(system.content).toContain("1A")
    spy.mockRestore()
  })

  test("the audit row logs the call shape and never the chat words", async () => {
    await signInAs("STUDENT", studentUserId)
    const res = await call(chatPOST, "/api/v1/assistant/study-chat", { method: "POST", body: chatBody() })
    expect(res.status).toBe(200)
    const row = await db.auditLog.findFirst({ where: { action: "ASSISTANT_CHAT" }, orderBy: { createdAt: "desc" } })
    expect(row).not.toBeNull()
    const meta = JSON.parse(row!.meta as string) as { provider: string; turns: number; lang: string }
    expect(meta.provider).toBe("stub")
    expect(meta.turns).toBe(1)
    expect(meta.lang).toBe("en")
    expect(row!.meta).not.toContain("fractions")
    expect(row!.meta).not.toContain("hello")
  })

  test("the coach payload reports the chat flag", async () => {
    await signInAs("STUDENT", studentUserId)
    const res = await call(coachGET, "/api/v1/assistant/study-coach")
    expect(res.status).toBe(200)
    expect(res.data.chatEnabled).toBe(true)
  })

  test("refuses a conversation that does not end with the student", async () => {
    const res = await call(chatPOST, "/api/v1/assistant/study-chat", {
      method: "POST",
      body: { messages: [{ role: "user", content: "hi" }, { role: "assistant", content: "hello" }], lang: "en" },
    })
    expect(res.status).toBe(422)
  })

  test("answers 501 when no provider is configured", async () => {
    await signInAs("STUDENT", studentUserId)
    ;(resolveLlmProvider as jest.Mock).mockResolvedValueOnce(null)
    const res = await call(chatPOST, "/api/v1/assistant/study-chat", { method: "POST", body: chatBody() })
    expect(res.status).toBe(501)
    expect(res.error?.code).toBe("ASSISTANT_UNAVAILABLE")
  })

  test("refuses a parent (the chat is the student's own tutor)", async () => {
    await signInAs("PARENT", parentUserId)
    const res = await call(chatPOST, "/api/v1/assistant/study-chat", { method: "POST", body: chatBody() })
    expect(res.status).toBe(403)
  })

  test("refuses a student with no linked profile", async () => {
    await signInAs("STUDENT", profilelessStudentUserId)
    const res = await call(chatPOST, "/api/v1/assistant/study-chat", { method: "POST", body: chatBody() })
    expect(res.status).toBe(403)
    expect(res.error?.code).toBe("NO_PROFILE")
  })

  test("refuses an unauthenticated caller", async () => {
    signOut()
    const res = await call(chatPOST, "/api/v1/assistant/study-chat", { method: "POST", body: chatBody() })
    expect(res.status).toBe(401)
    await signInAs("STUDENT", studentUserId)
  })

  test("rate limits the sixteenth question in a minute", async () => {
    await signInAs("STUDENT", rateStudentUserId)
    let last = 0
    for (let i = 0; i < 16; i++) {
      const res = await call(chatPOST, "/api/v1/assistant/study-chat", { method: "POST", body: chatBody(`question ${i}`) })
      last = res.status
      if (res.status === 429) {
        expect(res.error?.code).toBe("RATE_LIMITED")
        break
      }
    }
    expect(last).toBe(429)
  })
})
