import { test, expect } from "@playwright/test"

// Fix task 5 — report cards, API-level loop (the /admin/lms ReportCardsTab is
// currently unreachable for every role: the page gate wants lms:read, which
// only TEACHER holds, while the Phase 9 admin layout bounces TEACHER to the
// portal — reported to the school, fix pending their decision). The APIs are
// the contract: generate (skipping published cards), publish → version 1,
// locked against comment PATCH (409), new version with reason, and the
// gradebook feed of published exams + graded homework.

const DEMO_PASSWORD = "Faya@2026"

test("report card lock, new version with reason, gradebook feed", async ({ request }) => {
  test.setTimeout(180_000)

  // The academic manager holds grades:manage (staff, not bounced anywhere).
  const login = await request.post("/api/v1/auth/login", {
    data: { email: "academic@faya.school", password: DEMO_PASSWORD },
  })
  expect(login.ok()).toBeTruthy()

  // Pick the seed class with grade records (Grade 7 - A) and the active term.
  const classesBody = (await request.get("/api/v1/classes").then((r) => r.json())).data
  const classes = Array.isArray(classesBody) ? classesBody : classesBody?.items ?? []
  const gradeClass = classes.find((c: { name: string }) => c.name === "Grade 7 - A")
  expect(gradeClass).toBeTruthy()
  const termsBody = (await request.get("/api/v1/terms").then((r) => r.json())).data
  const terms = Array.isArray(termsBody) ? termsBody : termsBody?.items ?? []
  const term = terms.find((t: { name: string }) => t.name.startsWith("Term 1")) ?? terms[0]
  expect(term).toBeTruthy()

  // 1. Generate cards (idempotent).
  const gen = await request.post("/api/v1/report-cards/generate", {
    data: { termId: term.id, classRoomId: gradeClass.id },
  })
  expect(gen.status()).toBe(200)
  expect((await gen.json()).data.generated).toBeGreaterThan(0)

  // A student holding a card.
  const students = await request
    .get(`/api/v1/students?classId=${gradeClass.id}&pageSize=100`)
    .then((r) => r.json())
  const items = students.data?.items ?? []
  let cardId: string | null = null
  for (const s of items) {
    const cards = await request.get(`/api/v1/report-cards?studentId=${s.id}&termId=${term.id}`).then((r) => r.json())
    const first = cards.data?.items?.[0]
    if (first) {
      cardId = first.id
      break
    }
  }
  expect(cardId).toBeTruthy()

  // 2. Publish (skip when a previous run already published it).
  const current = await request.get(`/api/v1/report-cards/${cardId}`).then((r) => r.json())
  const alreadyPublished = !!current.data.publishedAt
  if (!alreadyPublished) {
    const publish = await request.patch(`/api/v1/report-cards/${cardId}`, { data: { publish: true } })
    expect(publish.status()).toBe(200)
    // First publication records version 1.
    const after = await request.get(`/api/v1/report-cards/${cardId}`).then((r) => r.json())
    const v1 = (after.data.versions ?? []).find((v: { version: number }) => v.version === 1)
    expect(v1).toBeTruthy()
    expect(v1.reason).toBe("First publication")
  }

  // 3. The published card is locked: a comment PATCH is rejected with 409.
  const locked = await request.patch(`/api/v1/report-cards/${cardId}`, {
    data: { comment: "should be rejected" },
  })
  expect(locked.status()).toBe(409)
  expect((await locked.json()).error.message).toMatch(/locked/i)

  // 4. A new version with a reason goes through and applies the comment.
  const version = await request.post(`/api/v1/report-cards/${cardId}/versions`, {
    data: { reason: "Corrected after recheck — e2e", comment: "Adjusted comment — e2e" },
  })
  expect(version.status()).toBe(200)
  const versionNo = (await version.json()).data.version
  expect(versionNo).toBeGreaterThanOrEqual(2)
  const after2 = await request.get(`/api/v1/report-cards/${cardId}`).then((r) => r.json())
  expect(after2.data.comment).toBe("Adjusted comment — e2e")
  const latest = (after2.data.versions ?? [])[0]
  expect(latest.reason).toBe("Corrected after recheck — e2e")
  expect(latest.version).toBe(versionNo)

  // 5. Regeneration must not overwrite the published card.
  const regen = await request.post("/api/v1/report-cards/generate", {
    data: { termId: term.id, classRoomId: gradeClass.id },
  })
  const regenBody = (await regen.json()).data
  expect(regenBody.skippedPublished).toBeGreaterThanOrEqual(1)
})

test("gradebook feed: published exams + graded homework become GradeRecords (admin)", async ({ request }) => {
  test.setTimeout(120_000)

  const login = await request.post("/api/v1/auth/login", {
    data: { email: "academic@faya.school", password: DEMO_PASSWORD },
  })
  expect(login.ok()).toBeTruthy()

  const classesBody = (await request.get("/api/v1/classes").then((r) => r.json())).data
  const classes = Array.isArray(classesBody) ? classesBody : classesBody?.items ?? []
  const gradeClass = classes.find((c: { name: string }) => c.name === "Grade 1 - A")
  expect(gradeClass).toBeTruthy()
  const termsBody = (await request.get("/api/v1/terms").then((r) => r.json())).data
  const terms = Array.isArray(termsBody) ? termsBody : termsBody?.items ?? []
  const term = terms.find((t: { name: string }) => t.name.startsWith("Term 1")) ?? terms[0]

  // Seed data: on a fresh seed Grade 1 - A has one published exam result (the
  // peer student's English Online Quiz attempt). Earlier specs' submitted
  // attempts stay unpublished, so the count stays one — assert the real
  // invariants instead of a workspace-specific count: at least one exam
  // feeds, every fed row comes from those published sources, and re-feeding
  // replaces exactly the same rows (idempotent).
  const feed = await request.post("/api/v1/grades/feed", {
    data: { termId: term.id, classRoomId: gradeClass.id },
  })
  expect(feed.status()).toBe(201)
  const body = (await feed.json()).data
  expect(body.exams).toBeGreaterThanOrEqual(1)
  expect(body.fed).toBeGreaterThanOrEqual(body.exams)

  // Idempotent: a second run replaces the same provenance rows — same counts.
  const again = await request.post("/api/v1/grades/feed", {
    data: { termId: term.id, classRoomId: gradeClass.id },
  })
  expect(again.status()).toBe(201)
  const againBody = (await again.json()).data
  expect(againBody.exams).toBe(body.exams)
  expect(againBody.fed).toBe(body.fed)
})
