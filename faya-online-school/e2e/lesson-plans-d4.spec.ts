import { test, expect, type Page } from "@playwright/test"

// D4 — the small lesson-plan corrections, walked in the browser:
//  - reload → press Edit → change the text → press Update (the old card did
//    NOTHING unless a class was picked first);
//  - Delete asks first;
//  - planning the same class-subject-day again says so in plain words;
//  - the admin read list filters by class and date.
// The plan is planted through the API with exactly the payloads the screens send.

const DEMO_PASSWORD = "Faya@2026"

async function signIn(page: Page, email: string, next: string) {
  await page.goto(`/login?next=${next}`)
  await page.getByLabel(/email|البريد الإلكتروني/i).fill(email)
  await page.getByLabel(/password|كلمة المرور/i).fill(DEMO_PASSWORD)
  await page.getByTestId("password-login").click()
  await page.waitForURL(new RegExp(next.replace("/", "\\/")))
}

async function apiSession(
  playwright: { request: { newContext(options?: { baseURL?: string }): Promise<import("@playwright/test").APIRequestContext> } },
  baseURL: string,
  email: string
) {
  const ctx = await playwright.request.newContext({ baseURL })
  const login = await ctx.post("/api/v1/auth/login", { data: { email, password: DEMO_PASSWORD } })
  expect(login.ok()).toBe(true)
  return ctx
}

async function pickCombobox(page: Page, trigger: import("@playwright/test").Locator, label: string | RegExp) {
  await trigger.click()
  await page.getByRole("option", { name: label }).click()
}

test.describe("D4 teacher lesson plans", () => {
  for (const locale of ["en", "ar"] as const) {
    test(`reload, Edit, change, Update; Delete asks first; a second plan for the day says so (${locale})`, async ({ page, baseURL, playwright }) => {
      const base = baseURL ?? "http://localhost:3000"
      if (locale === "ar") await page.context().addCookies([{ name: "faya_locale", value: "ar", url: base }])
      const ar = locale === "ar"

      const teacherApi = await apiSession(playwright, base, "teacher@faya.school")
      const pairs = (await (await teacherApi.get("/api/v1/lesson-plans/classes")).json()).data.classSubjects as {
        classRoom: { id: string; name: string; nameAr: string }
        subject: { id: string; name: string; nameAr: string }
      }[]
      expect(pairs.length).toBeGreaterThan(0)
      const pair = pairs[0]
      const pairLabel = `${ar ? pair.classRoom.nameAr : pair.classRoom.name} — ${ar ? pair.subject.nameAr : pair.subject.name}`
      // A real calendar day; anything with plans from earlier runs is cleaned.
      const day = "2026-12-24"

      // Remove a leftover plan of the same class-subject-day from earlier runs.
      const mine = (await (await teacherApi.get("/api/v1/lesson-plans")).json()).data.plans as {
        id: string
        date: string
        classRoom: { id: string }
        subject: { id: string }
      }[]
      for (const stale of mine.filter((p) => p.classRoom.id === pair.classRoom.id && p.subject.id === pair.subject.id && p.date.startsWith(day))) {
        expect((await teacherApi.delete(`/api/v1/lesson-plans/${stale.id}`)).ok()).toBe(true)
      }

      // Plant the plan through the API.
      const goals = ar ? "أهداف اليوم" : "Goals for the day"
      const created = await teacherApi.post("/api/v1/lesson-plans", {
        data: { classRoomId: pair.classRoom.id, subjectId: pair.subject.id, date: day, goals, steps: ar ? "الخطوات" : "Step by step" },
      })
      expect(created.ok()).toBe(true)
      const planId = (await created.json()).data.plan.id

      await signIn(page, "teacher@faya.school", "/portal")
      const card = page.getByTestId("teacher-lesson-plans")
      await expect(card.getByTestId("lesson-plans-list")).toBeVisible()

      // THE FIX: reload the page, press Edit, change the text, press Update —
      // with NO class picked first, exactly the flow that used to do nothing.
      await page.reload()
      const item = card.locator("li", { has: page.getByTestId(`lesson-plans-edit-${planId}`) })
      await expect(item).toBeVisible()
      await item.getByTestId(`lesson-plans-edit-${planId}`).click()
      await card.getByTestId("lesson-plans-goals").fill(`${goals} v2`)
      await card.getByTestId("lesson-plans-save").click()
      await expect(card.locator("li", { hasText: `${goals} v2` })).toBeVisible()

      // Delete asks first: the confirm dialog stands between press and delete.
      await card.getByTestId(`lesson-plans-delete-${planId}`).click()
      await expect(page.getByRole("dialog")).toBeVisible()
      await page.getByRole("button", { name: ar ? "حذف" : "Delete" }).click()
      await expect(card.locator("li", { hasText: `${goals} v2` })).toHaveCount(0)

      // A second plan for the same class-subject-day: the first save succeeds
      // (the earlier plan was deleted), the SECOND says so in plain words.
      await pickCombobox(page, card.getByRole("combobox"), pairLabel)
      await card.getByTestId("lesson-plans-date").fill(day)
      await card.getByTestId("lesson-plans-goals").fill(ar ? "خطة ثانية" : "A second plan")
      await card.getByTestId("lesson-plans-steps").fill("1")
      await card.getByTestId("lesson-plans-save").click()
      await expect(card.getByText(ar ? "تم حفظ التحضير" : "Plan saved")).toBeVisible()
      await card.getByTestId("lesson-plans-goals").fill(ar ? "محاولة ثالثة" : "A third attempt")
      await card.getByTestId("lesson-plans-steps").fill("1")
      await card.getByTestId("lesson-plans-save").click()
      await expect(card.getByText(ar ? "توجد خطة لهذا الصف والمادة ويوم بالفعل" : "already exists")).toBeVisible()

      await teacherApi.dispose()
    })
  }
})

test.describe("D4 admin lesson-plan read list", () => {
  for (const locale of ["en", "ar"] as const) {
    test(`the principal sees every plan and filters by class and date (${locale})`, async ({ page, baseURL, playwright }) => {
      const base = baseURL ?? "http://localhost:3000"
      if (locale === "ar") await page.context().addCookies([{ name: "faya_locale", value: "ar", url: base }])
      const ar = locale === "ar"

      const teacherApi = await apiSession(playwright, base, "teacher@faya.school")
      const pairs = (await (await teacherApi.get("/api/v1/lesson-plans/classes")).json()).data.classSubjects as {
        classRoom: { id: string; name: string; nameAr: string }
        subject: { id: string; name: string; nameAr: string }
      }[]
      const pair = pairs[0]
      const goalsText = `D4 admin ${Date.now()}`
      const created = await teacherApi.post("/api/v1/lesson-plans", {
        data: { classRoomId: pair.classRoom.id, subjectId: pair.subject.id, date: "2026-12-23", goals: goalsText, steps: "s" },
      })
      expect(created.ok()).toBe(true)
      const planId = (await created.json()).data.plan.id

      await signIn(page, "principal@faya.school", "/admin/lesson-plans")
      const list = page.getByTestId("lesson-plans-admin-list")
      await expect(list).toBeVisible()
      await expect(list).toContainText(goalsText)

      // Filter by class: the plan is in this class, so it stays.
      const classesJson = (await (await page.request.get("/api/v1/classes")).json()).data
      const classes = (Array.isArray(classesJson) ? classesJson : classesJson.items) as { id: string; name: string; nameAr: string }[]
      const cls = classes.find((c) => c.id === pair.classRoom.id)!
      await pickCombobox(page, page.getByRole("combobox").nth(0), ar ? cls.nameAr : cls.name)
      await expect(list).toContainText(goalsText)

      // Filter by a day with no plans: the list empties with the plain message.
      await page.getByTestId("lesson-plans-admin-date").fill("2020-01-01")
      await expect(page.getByText(ar ? "لا توجد خطط تطابق المرشحات" : "No lesson plans match the filters")).toBeVisible()

      // Back to no filters: the plan is there again. Then clean up.
      await page.getByTestId("lesson-plans-admin-date").fill("")
      await expect(list).toContainText(goalsText)
      expect((await teacherApi.delete(`/api/v1/lesson-plans/${planId}`)).ok()).toBe(true)
      await teacherApi.dispose()
    })
  }
})
