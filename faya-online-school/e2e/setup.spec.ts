import { test, expect } from "@playwright/test"

// First-run setup. It needs a server on a new empty database, started with a
// SETUP_KEY; pass the same value as E2E_SETUP_KEY. Skipped otherwise.

const KEY = process.env.E2E_SETUP_KEY

test.skip(!KEY, "needs an empty database and E2E_SETUP_KEY")

test("the first person creates the school and signs in", async ({ page }) => {
  await page.goto("/login")
  await expect(page.getByTestId("demo-logins")).toHaveCount(0)
  await page.getByRole("link", { name: "First time here? Set up the school" }).click()

  await page.getByLabel("Setup key").fill(KEY!)
  await page.getByLabel("School name in English").fill("Browser School")
  await page.getByLabel("School name in Arabic").fill("مدرسة المتصفح")
  await page.getByLabel("Your name").fill("Browser Admin")
  await page.getByLabel("Email").fill("owner@example.com")
  await page.getByLabel("Password", { exact: true }).fill("chosen-by-me-7")
  await page.getByLabel("Password again").fill("chosen-by-me-7")
  await page.getByRole("button", { name: "Create the school" }).click()

  await page.getByRole("link", { name: "Go to sign in" }).click()
  await page.getByLabel("Email").fill("owner@example.com")
  await page.getByLabel("Password").fill("chosen-by-me-7")
  await page.getByTestId("password-login").click()
  await page.waitForURL((url) => url.pathname === "/admin")

  await page.goto("/setup")
  await expect(page).not.toHaveURL(/\/setup/)
})
