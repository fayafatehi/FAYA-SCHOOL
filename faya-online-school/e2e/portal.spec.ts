import { test, expect, type BrowserContext, type Page } from "@playwright/test"

// P9-04 journey 2 — portal journeys: parent dashboard, portal header links to
// /portal/pay and /portal/live, student dashboard info cards.
//
// Selectors come from the real components:
//  - src/app/portal/page.tsx PortalShell header: links "Live sessions"
//    (dict.liveSessions.title) and "Online payments" (dict.onlinePay.title,
//    shown for STUDENT/PARENT only).
//  - src/components/app/portal/parent-portal.tsx: h1 = t.portal.title
//    ("My School"), data-testid="parent-portal", overview tab cards in
//    data-testid="parent-overview".
//  - src/components/app/portal/student-portal.tsx: h1 "My School",
//    data-testid="student-portal", StudentOverview cards in
//    data-testid="student-overview" (welcome card + stat cards).
//
// Sign-in notes:
//  - The login page always router.push()es its `next` query param (default
//    "/admin"), so portal sign-ins use /login?next=/portal and await the URL
//    with a pathname predicate (a bare regex can false-match the login page's
//    own ?next query string — same approach as e2e/phase5.spec.ts).
//  - POST /api/v1/auth/login rate-limits to 10 attempts per IP per minute,
//    so the faya_session cookie is captured per account and reused
//    (worker memory; workers: 1 in playwright.config.ts) — a stale/missing
//    cookie simply falls back to a fresh UI sign-in.
//
// ADAPTED JOURNEY (documented): the tracker asked for an "announcements
// section" on /portal, but the parent portal has no announcements section in
// the current UI — "announcements" only exists as an admin module
// (/admin/announcements) and on the public site. The overview dashboard cards
// (child stat chips: outstanding fees, attendance, absences) are asserted
// instead, which is the equivalent "what matters today" section.

const PARENT_EMAIL = "parent@faya.school"
const STUDENT_EMAIL = "student@faya.school"
const DEMO_PASSWORD = "Faya@2026"

type SessionCookies = Awaited<ReturnType<BrowserContext["cookies"]>>
const sessionCookieCache = new Map<string, SessionCookies>()

/** UI sign-in into `nextPath`, reusing a cached faya_session when possible. */
async function signInTo(page: Page, email: string, nextPath: string) {
  const cached = sessionCookieCache.get(email)
  if (cached?.length) {
    await page.context().addCookies(cached)
    await page.goto(nextPath)
    if (!page.url().includes("/login")) return
  }
  await page.goto(`/login?next=${encodeURIComponent(nextPath)}`)
  await page.getByLabel("Email").fill(email)
  await page.getByLabel("Password").fill(DEMO_PASSWORD)
  // The password submit's testid, not the "Sign in" role: the role locator
  // also matches "Sign in with passkey" (strict-mode violation).
  await page.getByTestId("password-login").click()
  await page.waitForURL((url) => url.pathname === nextPath)
  const fresh = (await page.context().cookies()).filter((c) => c.name === "faya_session")
  if (fresh.length > 0) sessionCookieCache.set(email, fresh)
}

test("parent login renders the portal dashboard with overview cards", async ({ page }) => {
  await signInTo(page, PARENT_EMAIL, "/portal")
  await expect(page).toHaveURL(/\/portal/)
  await expect(page.getByRole("heading", { level: 1, name: "My School" })).toBeVisible()
  await expect(page.getByTestId("parent-portal")).toBeVisible()
  // ADAPTED (see file comment): overview cards, not an announcements section.
  await expect(page.getByTestId("parent-overview")).toBeVisible()
})

test("parent navigates to /portal/pay via the header link", async ({ page }) => {
  await signInTo(page, PARENT_EMAIL, "/portal")
  const payLink = page.getByRole("link", { name: "Online payments" })
  await expect(payLink).toBeVisible()
  await payLink.click()
  await page.waitForURL((url) => url.pathname === "/portal/pay")
  await expect(page.getByRole("heading", { level: 1, name: "Online payments" })).toBeVisible()
})

test("portal live sessions page renders", async ({ page }) => {
  await signInTo(page, PARENT_EMAIL, "/portal")
  await page.getByRole("link", { name: "Live sessions" }).click()
  await page.waitForURL((url) => url.pathname === "/portal/live")
  await expect(page.getByRole("heading", { level: 1, name: "Live sessions" })).toBeVisible()
})

test("student login renders the portal with info cards", async ({ page }) => {
  await signInTo(page, STUDENT_EMAIL, "/portal")
  await expect(page.getByRole("heading", { level: 1, name: "My School" })).toBeVisible()
  await expect(page.getByTestId("student-portal")).toBeVisible()
  // StudentOverview: welcome card + stat cards (attendance, inbox, assignments due).
  await expect(page.getByTestId("student-overview")).toBeVisible()
  await expect(page.getByText("Welcome", { exact: false }).first()).toBeVisible()
})
