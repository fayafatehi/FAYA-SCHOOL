import { test, expect, type Page } from "@playwright/test"

// D3 — badges and portfolio follow the portfolio access model:
//  - the family sees the comments on portfolio items (author + date), and the
//    student can Edit and Delete what THEY added (Delete asks first);
//  - a principal sees the Award button on admin/achievements — and none of
//    what they may not do (no sync, no new badge) — awards and takes a badge
//    back in the dialog, and the admin portfolio tab has comments with a box
//    to add one and NO add form.
// Sign-in follows e2e/smoke.spec.ts (UI sign-in); data is planted through the
// API with exactly the payloads the screens send.

const DEMO_PASSWORD = "Faya@2026"

async function signIn(page: Page, email: string, next: string) {
  await page.goto(`/login?next=${next}`)
  await page.getByLabel(/email|البريد الإلكتروني/i).fill(email)
  await page.getByLabel(/password|كلمة المرور/i).fill(DEMO_PASSWORD)
  await page.getByTestId("password-login").click()
  await page.waitForURL(new RegExp(next.replace("/", "\\/")))
}

/** A request context with the signed-in session of one demo user. */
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

async function pickCombobox(page: Page, index: number, label: string | RegExp) {
  const trigger = page.getByRole("combobox").nth(index)
  await trigger.click()
  await page.getByRole("option", { name: label }).click()
}

test.describe("D3 student portfolio (family)", () => {
  for (const locale of ["en", "ar"] as const) {
    test(`comments visible, the student edits and deletes their own work (${locale})`, async ({ page, baseURL, playwright }) => {
      const base = baseURL ?? "http://localhost:3000"
      if (locale === "ar") await page.context().addCookies([{ name: "faya_locale", value: "ar", url: base }])
      const ar = locale === "ar"

      const studentApi = await apiSession(playwright, base, "student@faya.school")
      const superApi = await apiSession(playwright, base, "superadmin@faya.school")

      // Whose portfolio? The family payload names the student.
      const me = (await (await studentApi.get("/api/v1/assistant/achievements")).json()).data as {
        students: { studentId: string; portfolio: { id: string; title: string }[] }[]
      }
      const studentId = me.students[0].studentId

      // The student adds an item through the API (the exact screen payload).
      const title = `D3 e2e ${Date.now()}`
      const created = await studentApi.post(`/api/v1/students/${studentId}/portfolio`, {
        multipart: { kind: "OTHER", title, date: "2026-12-22" },
      })
      expect(created.ok()).toBe(true)
      const refreshed = (await (await studentApi.get("/api/v1/assistant/achievements")).json()).data as {
        students: { portfolio: { id: string; title: string }[] }[]
      }
      const item = refreshed.students[0].portfolio.find((p) => p.title === title)!
      expect(item).toBeTruthy()

      // A comment from the school arrives — the family must SEE it.
      const comment = await superApi.post(`/api/v1/students/${studentId}/portfolio/${item.id}/comments`, {
        data: { body: ar ? "عمل رائع!" : "Great work!" },
      })
      expect(comment.ok()).toBe(true)
      await studentApi.dispose()

      await signIn(page, "student@faya.school", "/portal")
      const block = page.getByTestId(`portfolio-item-${item.id}`)
      await expect(block).toBeVisible()
      // The comment with its author and the date.
      await expect(block.getByTestId(`portfolio-comments-${item.id}`)).toContainText(ar ? "عمل رائع!" : "Great work!")

      // Edit: change the title and press Save.
      await block.getByTestId("portfolio-edit").click()
      await block.getByTestId("portfolio-edit-title").fill(`${title} v2`)
      await block.getByTestId("portfolio-edit-save").click()
      await expect(block).toContainText(`${title} v2`)

      // Delete asks first, then the item is gone.
      await block.getByTestId("portfolio-delete").click()
      await page.getByRole("button", { name: ar ? "حذف" : "Delete" }).click()
      await expect(page.getByTestId(`portfolio-item-${item.id}`)).toHaveCount(0)
      await superApi.dispose()
    })
  }
})

test.describe("D3 principal on admin/achievements", () => {
  for (const locale of ["en", "ar"] as const) {
    test(`a principal awards and takes back a badge, comments on a portfolio item, and sees no admin buttons (${locale})`, async ({ page, baseURL, playwright }) => {
      const base = baseURL ?? "http://localhost:3000"
      if (locale === "ar") await page.context().addCookies([{ name: "faya_locale", value: "ar", url: base }])
      const ar = locale === "ar"

      const principalApi = await apiSession(playwright, base, "principal@faya.school")
      const studentApi = await apiSession(playwright, base, "student@faya.school")
      const adminApi = await apiSession(playwright, base, "superadmin@faya.school")

      // Whose badge? A demo student with their class and names.
      const family = (await (await studentApi.get("/api/v1/assistant/achievements")).json()).data as {
        students: { studentId: string; fullName: string; fullNameAr: string | null; studentNo: string }[]
      }
      const target = family.students[0]
      const students = (await (await adminApi.get("/api/v1/students?pageSize=300")).json()).data.items as {
        id: string
        fullName: string
        fullNameAr: string | null
        studentNo: string
        className: string | null
      }[]
      const row = students.find((s) => s.id === target.studentId)!
      expect(row.className).toBeTruthy()

      // A student who does NOT already hold the badge, with their class and
      // names (the seed gives some students badges already).
      let studentLabel = ""
      let classLabel = ""
      let studentId = ""
      for (const s of students) {
        if (!s.className) continue
        const held = (await (await principalApi.get(`/api/v1/students/${s.id}/badges`)).json()).data.items as { badge: { code: string } }[]
        if (held.some((b) => b.badge.code === "PRINCIPAL_AWARD")) continue
        studentId = s.id
        const classesJson = (await (await adminApi.get("/api/v1/classes")).json()).data
        const classes = (Array.isArray(classesJson) ? classesJson : classesJson.items) as { id: string; name: string; nameAr: string }[]
        const cls = classes.find((c) => c.name === s.className)!
        classLabel = ar ? cls.nameAr : cls.name
        studentLabel = `${ar ? s.fullNameAr : s.fullName} · ${s.studentNo}`
        break
      }
      expect(studentId).toBeTruthy()

      // A manual badge from the catalog (the seed ships PRINCIPAL_AWARD).
      const defs = (await (await principalApi.get("/api/v1/badges/definitions")).json()).data.items as {
        id: string
        code: string
        name: string
        nameAr: string
        rule: string | null
        isActive: boolean
        icon: string
      }[]
      const badge = defs.find((d) => d.code === "PRINCIPAL_AWARD" && d.isActive)!
      const badgeLabel = `${badge.icon} ${ar ? badge.nameAr : badge.name}`

      // An item to look at in the portfolio tab (added by the student — an
      // admin cannot add, that is the point). It belongs to the family's child.
      const pfTitle = `D3 admin ${Date.now()}`
      const pf = await studentApi.post(`/api/v1/students/${target.studentId}/portfolio`, {
        multipart: { kind: "OTHER", title: pfTitle, date: "2026-12-22" },
      })
      expect(pf.ok()).toBe(true)
      const pfItemId = (await pf.json()).data.id

      // Labels for the family's child in the portfolio tab.
      const classesJson2 = (await (await adminApi.get("/api/v1/classes")).json()).data
      const classes2 = (Array.isArray(classesJson2) ? classesJson2 : classesJson2.items) as { id: string; name: string; nameAr: string }[]
      const targetCls = classes2.find((c) => c.name === row.className)!
      const targetClassLabel = ar ? targetCls.nameAr : targetCls.name
      const targetStudentLabel = `${ar ? target.fullNameAr : target.fullName} · ${target.studentNo}`

      await signIn(page, "principal@faya.school", "/admin/achievements")

      // The principal sees the Award button — and NOTHING they may not do:
      // no sync, no new badge, no definition edit.
      await expect(page.getByTestId("badge-award")).toBeVisible()
      await expect(page.getByTestId("badge-sync")).toHaveCount(0)
      await expect(page.getByTestId("badge-new")).toHaveCount(0)

      // Award: class → student → badge → reason → Award.
      await page.getByTestId("badge-award").click()
      const dialog = page.getByRole("dialog")
      await pickCombobox(page, 0, classLabel)
      await pickCombobox(page, 1, studentLabel)
      await pickCombobox(page, 2, badgeLabel)
      await dialog.getByTestId("badge-award-reason").fill(ar ? "تفوق رائع" : "Outstanding work")
      await dialog.getByTestId("badge-award-confirm").click()
      // The dialog now lists the held badge with its Revoke button.
      const heldRow = dialog.getByTestId(`badge-held-${badge.id}`)
      await expect(heldRow).toBeVisible()

      // Take it back: Revoke asks first, then the badge leaves the held list.
      await heldRow.getByRole("button", { name: ar ? "سحب" : "Revoke" }).click()
      await page.getByRole("button", { name: ar ? "حذف" : "Delete" }).click()
      await expect(dialog.getByTestId(`badge-held-${badge.id}`)).toHaveCount(0)
      // Reload to leave the award dialog before the portfolio tab.
      await page.goto("/admin/achievements")

      // Portfolio tab: the add form is GONE; the comments box is there.
      await page.getByRole("tab", { name: ar ? "ملف الإنجاز" : "Portfolio" }).click()
      await pickCombobox(page, 0, targetClassLabel)
      await pickCombobox(page, 1, targetStudentLabel)
      await expect(page.getByTestId("portfolio-add")).toHaveCount(0)
      await expect(page.getByTestId("portfolio-items")).toBeVisible()
      await expect(page.getByTestId("portfolio-items")).toContainText(pfTitle)
      await page.getByTestId(`portfolio-comment-input-${pfItemId}`).fill(ar ? "واصل التألق!" : "Keep it up!")
      await page.getByTestId(`portfolio-comment-send-${pfItemId}`).click()
      await expect(page.getByTestId("portfolio-items")).toContainText(ar ? "واصل التألق!" : "Keep it up!")

      await principalApi.dispose()
      await studentApi.dispose()
      await adminApi.dispose()
    })
  }
})
