import { test, expect, type Page } from "@playwright/test"

// Fix task 4 — teachers can open the files students upload with their
// homework, through a protected download. Full loop: the student submits a
// text file to the seed assignment taught by teacher@faya.school in the
// student's class ("P9 Integration Assignment"), then the teacher opens the
// grading dialog,
// follows the "Open file" link and sees the student's text. Protection: the
// same URL from a STUDENT session is rejected (403).

const DEMO_PASSWORD = "Faya@2026"
const FILE_TEXT = "My homework answer for the file download test."

async function signIn(page: Page, email: string, next: string) {
  await page.goto(`/login?next=${next}`)
  await page.getByLabel(/email/i).fill(email)
  await page.getByLabel(/password/i).fill(DEMO_PASSWORD)
  await page.getByTestId("password-login").click()
}

test("teacher opens a student's uploaded homework file; student is denied", async ({ page, browser }) => {
  test.setTimeout(180_000)

  // 1. Student submits homework with a file attachment to the Arabic assignment.
  await signIn(page, "student@faya.school", "/portal")
  await page.getByRole("tab", { name: /^Homework$|الواجبات/ }).click()
  // Re-submitting a graded submission asks for confirmation — accept it.
  page.on("dialog", (d) => d.accept())
  const hwCard = page.locator("[data-slot='card']", { hasText: "P9 Integration Assignment" }).first()
  await hwCard.waitFor({ state: "visible", timeout: 30_000 })
  await hwCard.getByRole("button", { name: /submit my work|update submission|أرسل عملي|تحديث التسليم/i }).click()
  await page.getByLabel(/attach a file|أرفق ملفاً/i).setInputFiles({
    name: "my-homework.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(FILE_TEXT, "utf8"),
  })
  // Scope the dialog's own submit button (the card button shares the label).
  await page.locator("[data-slot='dialog-content'] button[type='submit']").click()
  await expect(page.locator("[data-slot='dialog-content']")).toHaveCount(0, { timeout: 30_000 })

  // 2. The teacher opens the file through the protected route.
  const teacher = await browser.newContext()
  const tp = await teacher.newPage()
  await signIn(tp, "teacher@faya.school", "/portal")
  await tp.getByRole("tab", { name: /^Assignments$|الواجبات/ }).first().click()
  // Each assignment renders as a bordered item div (not a Card).
  const hwAssignment = tp.locator("div.rounded-lg.border", { hasText: "P9 Integration Assignment" }).first()
  await hwAssignment.waitFor({ state: "visible", timeout: 30_000 })
  await hwAssignment.getByRole("button", { name: /grade submission|تصحيح التسليم/i }).click()
  const fileLink = tp.getByTestId("open-homework-file").first()
  await fileLink.waitFor({ state: "visible", timeout: 30_000 })

  // Follow the protected route with the teacher's session cookie.
  const fileUrl = await fileLink.evaluate((el: HTMLAnchorElement) => el.href)
  const served = await tp.evaluate(async (url) => {
    const r = await fetch(url)
    return { status: r.status, contentType: r.headers.get("content-type") ?? "", text: await r.text() }
  }, fileUrl)
  expect(served.status).toBe(200)
  expect(served.contentType).toContain("text/plain")
  expect(served.text).toContain(FILE_TEXT)
  await teacher.close()

  // 3. A student session hitting the same protected URL is denied (fresh
  //    context: the first student page is still signed in).
  const studentCtx = await browser.newContext()
  const sp = await studentCtx.newPage()
  await signIn(sp, "student@faya.school", "/portal")
  // Content wait: the sign-in POST must land before the fetch (a URL-based
  // wait would match the ?next= query string instantly).
  await sp.getByRole("tab", { name: /Homework|الواجبات/ }).waitFor({ state: "visible", timeout: 30_000 })
  const status = await sp.evaluate(async (url) => (await fetch(url)).status, fileUrl)
  expect(status).toBe(403)
  await studentCtx.close()
})
