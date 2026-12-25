import { test, expect } from "@playwright/test"

// C7 — the teacher coach coaches only what the viewer teaches. The card on the
// teacher portal shows exactly what the API scoped for this teacher: the
// weakest-subjects lines exist only for students whose filtered list is not
// empty, and the "Review first" line exists only when the payload names review
// content. Sign-in follows e2e/smoke.spec.ts (UI sign-in).

const DEMO_PASSWORD = "Faya@2026"

async function signIn(page: import("@playwright/test").Page, email: string, next: string) {
  await page.goto(`/login?next=${next}`)
  await page.getByLabel(/email|البريد الإلكتروني/i).fill(email)
  await page.getByLabel(/password|كلمة المرور/i).fill(DEMO_PASSWORD)
  await page.getByTestId("password-login").click()
  await page.waitForURL(new RegExp(next.replace("/", "\\/")))
}

async function coachPayload(playwright: { request: { newContext(options?: { baseURL?: string }): Promise<import("@playwright/test").APIRequestContext> } }, baseURL: string) {
  const teacher = await playwright.request.newContext({ baseURL })
  const login = await teacher.post("/api/v1/auth/login", { data: { email: "teacher@faya.school", password: DEMO_PASSWORD } })
  expect(login.ok()).toBe(true)
  const payload = await (await teacher.get("/api/v1/assistant/teacher-coach")).json()
  expect(payload.ok).toBe(true)
  await teacher.dispose()
  return payload.data as {
    evaluated: number
    students: { fullName: string; fullNameAr: string | null; weakestSubjects: { name: string; review: { title: string } | null }[] }[]
  }
}

test("the coach card shows only subjects the teacher may coach (English)", async ({ page, baseURL, playwright }) => {
  const data = await coachPayload(playwright, baseURL ?? "http://localhost:3000")
  const weakestRows = data.students.filter((s) => s.weakestSubjects.length > 0).length
  const reviewTitles = data.students.flatMap((s) => s.weakestSubjects.map((w) => w.review?.title).filter(Boolean) as string[])

  await signIn(page, "teacher@faya.school", "/portal")
  const card = page.getByTestId("teacher-coach-card")
  await expect(card).toBeVisible({ timeout: 20_000 })
  // The detailed students appear on the card.
  for (const s of data.students.slice(0, 3)) {
    await expect(card.getByText(s.fullName).or(card.getByText(s.fullNameAr ?? s.fullName))).toBeVisible()
  }
  // The weakest-subjects lines exist exactly for the students whose filtered
  // list is not empty — a subject the viewer does not teach never appears.
  await expect(card.getByText(/Weakest subjects:/)).toHaveCount(weakestRows)
  // The review-content line exists exactly when the payload names content.
  if (reviewTitles.length > 0) {
    await expect(card.getByText(/Review first:/)).toBeVisible()
    await expect(card.getByText(reviewTitles[0]!)).toBeVisible()
  } else {
    await expect(card.getByText(/Review first:/)).toHaveCount(0)
  }
})

test("بطاقة المدرب تعرض فقط المواد التي يدرسها المعلم (العربية)", async ({ page, baseURL, playwright }) => {
  await page.context().addCookies([{ name: "faya_locale", value: "ar", url: "http://localhost:3000" }])
  const data = await coachPayload(playwright, baseURL ?? "http://localhost:3000")
  const weakestRows = data.students.filter((s) => s.weakestSubjects.length > 0).length
  const reviewTitles = data.students.flatMap((s) => s.weakestSubjects.map((w) => w.review?.title).filter(Boolean) as string[])

  await signIn(page, "teacher@faya.school", "/portal")
  const card = page.getByTestId("teacher-coach-card")
  await expect(card).toBeVisible({ timeout: 20_000 })
  for (const s of data.students.slice(0, 3)) {
    await expect(card.getByText(s.fullNameAr ?? s.fullName)).toBeVisible()
  }
  await expect(card.getByText(/أضعف المواد:/)).toHaveCount(weakestRows)
  if (reviewTitles.length > 0) {
    await expect(card.getByText(/ابدأ المراجعة بـ/)).toBeVisible()
    await expect(card.getByText(reviewTitles[0]!)).toBeVisible()
  } else {
    await expect(card.getByText(/ابدأ المراجعة بـ/)).toHaveCount(0)
  }
})
