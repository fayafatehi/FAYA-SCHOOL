import { test, expect, type Page } from "@playwright/test"

// Staff invite a parent, the parent makes a login, and sees the child only
// after staff approve. Needs the demo data (npm run seed).

const DEMO_PASSWORD = "Faya@2026"
const PASSWORD = "chosen-by-me-7"

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login")
  await page.getByLabel(/email/i).fill(email)
  await page.getByLabel(/password/i).fill(password)
  await page.getByTestId("password-login").click()
  await page.waitForURL((url) => url.pathname !== "/login")
}

test("a parent joins by link and waits for approval", async ({ page, browser }) => {
  const parentName = `Invited Parent ${Date.now()}`
  const email = `parent-${Date.now()}@example.com`

  await signIn(page, "admin@faya.school", DEMO_PASSWORD)
  const { data } = await (await page.request.get("/api/v1/students?pageSize=1")).json()
  await page.goto(`/admin/students/${data.items[0].id}`)
  const added = await page.request.post(`/api/v1/students/${data.items[0].id}/guardians`, { data: { fullName: parentName, relationship: "OTHER", phone: "+967700000000" } })
  expect(added.ok()).toBeTruthy()
  await page.reload()
  await page.getByRole("button", { name: `Invite ${parentName}` }).click()
  await page.getByRole("button", { name: "Make the link" }).click()
  const link = await page.getByTestId("invite-link").inputValue()

  const visitor = await browser.newContext()
  const parent = await visitor.newPage()
  await parent.goto(link)
  await parent.getByLabel("Email").fill(email)
  await parent.getByLabel("Password", { exact: true }).fill(PASSWORD)
  await parent.getByLabel("Password again").fill(PASSWORD)
  await parent.getByRole("button", { name: "Create my login" }).click()
  await expect(parent.getByTestId("invite-done")).toContainText("after they approve")
  await parent.goto(link)
  await expect(parent.getByTestId("invite-invalid")).toBeVisible()

  await signIn(parent, email, PASSWORD)
  await expect(parent.getByText("No child is linked to this account yet")).toBeVisible()

  await page.goto("/admin/invitations")
  await page.getByTestId("parents-waiting").locator("div", { hasText: parentName }).getByRole("button", { name: "Approve" }).first().click()
  await page.getByRole("dialog").getByRole("button", { name: "Approve" }).click()
  await expect(page.getByTestId("parents-waiting")).not.toContainText(parentName)

  await parent.reload()
  await expect(parent.getByText("No child is linked to this account yet")).toHaveCount(0)
  await visitor.close()
})
