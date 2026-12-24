import { test, expect } from "@playwright/test"

// Notices for staff and teachers must never reach the public home page. They
// are pinned here, so they would come first if they did.

const DEMO_PASSWORD = "Faya@2026"

test("staff and teacher notices stay off the public home page", async ({ page, playwright, baseURL }) => {
  const admin = await playwright.request.newContext({ baseURL })
  const login = await admin.post("/api/v1/auth/login", { data: { email: "superadmin@faya.school", password: DEMO_PASSWORD } })
  expect(login.ok()).toBe(true)

  const stamp = Date.now()
  const created: string[] = []
  try {
    for (const audience of ["ALL", "STAFF", "TEACHERS"]) {
      const text = `${audience} notice ${stamp}`
      const res = await admin.post("/api/v1/announcements", { data: { title: text, titleAr: text, body: text, bodyAr: text, audience, pinned: true } })
      created.push((await res.json()).data.id)
    }

    await page.goto("/")
    await expect(page.getByText(`ALL notice ${stamp}`).first()).toBeVisible()
    await expect(page.getByText(`STAFF notice ${stamp}`)).toHaveCount(0)
    await expect(page.getByText(`TEACHERS notice ${stamp}`)).toHaveCount(0)
  } finally {
    for (const id of created) await admin.delete(`/api/v1/announcements?id=${id}`)
    await admin.dispose()
  }
})
