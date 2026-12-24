import { test, expect } from "@playwright/test"

// P9-04 journey 1 — authentication: login page renders, wrong password is
// rejected, admin sign-in lands on /admin with the sidebar, sign-out returns
// to /login.
//
// Selectors are taken from the real components:
//  - src/app/login/page.tsx: <Label htmlFor="email"> / htmlFor="password"
//    ("Email"/"Password"), the password submit button (data-testid
//    "password-login", accessible name "Sign in"), inline error div with
//    t.auth.errInvalid ("Invalid email or password"), h1 = t.common.appName.
//    The role locator for "Sign in" would also match "Sign in with passkey", so
//    the established password-login testid is used (same pattern as the other
//    specs since FUT-03).
//  - src/app/admin/layout.tsx: desktop <aside> sidebar ("School Management"
//    subtitle) with SidebarContent nav links.
//  - src/components/app/user-menu.tsx: trigger button aria-label={displayName}
//    ("School Administrator" for admin@faya.school per prisma/seed.ts) and
//    menu item t.common.logout ("Sign out").

const ADMIN_EMAIL = "admin@faya.school"
const ADMIN_NAME = "School Administrator"
const DEMO_PASSWORD = "Faya@2026"

async function signIn(page: import("@playwright/test").Page, email: string, password: string) {
  await page.goto("/login")
  await page.getByLabel("Email").fill(email)
  await page.getByLabel("Password").fill(password)
  await page.getByTestId("password-login").click()
}

test("login page renders the app title and the sign-in form", async ({ page }) => {
  await page.goto("/login")
  await expect(page.getByRole("heading", { level: 1, name: "FAYA Online School" })).toBeVisible()
  await expect(page.getByLabel("Email")).toBeVisible()
  await expect(page.getByLabel("Password")).toBeVisible()
  await expect(page.getByTestId("password-login")).toBeVisible()
})

test("wrong password shows an inline error and stays on /login", async ({ page }) => {
  await signIn(page, ADMIN_EMAIL, "not-the-password")
  await expect(page.getByText("Invalid email or password")).toBeVisible()
  await expect(page).toHaveURL(/\/login/)
})

test("admin login lands on /admin with the sidebar visible", async ({ page }) => {
  await signIn(page, ADMIN_EMAIL, DEMO_PASSWORD)
  await page.waitForURL(/\/admin/)
  await expect(page).toHaveURL(/\/admin/)
  // The persistent sidebar is a desktop affordance (hidden below md:); on the
  // mobile project the layout collapses it, so only assert it on wide viewports.
  const isDesktop = await page.evaluate(() => window.innerWidth >= 768)
  test.skip(!isDesktop, "sidebar is hidden below the md: breakpoint on mobile")
  // Desktop sidebar (aside, hidden md:flex) with the "School Management" tagline.
  await expect(page.locator("aside").getByText("School Management")).toBeVisible()
  // Nav is really rendered (first entry is the Dashboard link).
  await expect(page.locator("aside").getByRole("link", { name: "Dashboard" })).toBeVisible()
  await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible()
})

test("sign out returns to /login", async ({ page }) => {
  await signIn(page, ADMIN_EMAIL, DEMO_PASSWORD)
  await page.waitForURL(/\/admin/)
  await page.getByRole("button", { name: ADMIN_NAME }).click()
  await page.getByRole("menuitem", { name: "Sign out" }).click()
  await page.waitForURL(/\/login/)
  await expect(page).toHaveURL(/\/login/)
  await expect(page.getByRole("heading", { level: 1, name: "FAYA Online School" })).toBeVisible()
})
