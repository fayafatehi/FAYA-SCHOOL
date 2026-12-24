import { test, expect } from "@playwright/test"

// Fix task 2 — payslips are locked once the payroll run is processed.
// The seed DB has one PROCESSED run (2026-11, 15 payslips). The UI must
// render its payslips read-only with a lock notice; the API rejects
// adjustments with 422 (verified live in the task log + unit tests for the
// isPayrollRunLocked predicate).

const DEMO_PASSWORD = "Faya@2026"

test("processed payroll run shows locked payslips", async ({ page }) => {
  test.setTimeout(90_000)

  await page.goto("/login?next=/admin/hr")
  await page.getByLabel(/email/i).fill("admin@faya.school")
  await page.getByLabel(/password/i).fill(DEMO_PASSWORD)
  await page.getByTestId("password-login").click()
  await page.getByRole("tab", { name: /^Payroll|الرواتب/ }).waitFor({ state: "visible", timeout: 30_000 })

  await page.getByRole("tab", { name: /^Payroll|الرواتب/ }).click()
  // The processed run (2026-11) renders as a card with a Payslips button.
  const card = page.locator("[data-testid='hr-payroll'] [data-slot='card']", { hasText: "2026-11" }).first()
  await expect(card).toBeVisible({ timeout: 15_000 })
  await expect(card).toContainText(/Processed|مُعالجة|مكتملة/)
  await card.getByRole("button", { name: /Payslips|قسائم/i }).click()

  // Locked view: notice present, no editable number inputs in the table.
  await expect(page.getByTestId("payslips-locked")).toBeVisible({ timeout: 15_000 })
  await expect(page.getByTestId("payslips-locked")).toContainText(/locked|مقفلة/)
  await expect(page.locator("table input[type='number']")).toHaveCount(0)
  // Figures still visible (read-only): all 15 payslip rows render.
  await expect(page.locator("table tbody tr").first()).toBeVisible()
  expect(await page.locator("table tbody tr").count()).toBeGreaterThanOrEqual(15)
})
