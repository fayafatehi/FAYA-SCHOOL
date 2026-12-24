import { test, expect, type Page } from "@playwright/test"
import { PrismaClient } from "@prisma/client"

// Task 8 — in the all-children view, the buttons on each child's card act
// for THAT child: the permission request dialog shows the card's child, and
// the meeting dialog's child select is prefilled with the card's child. Both
// used the first child before. The same journey runs in English and in
// Arabic.
//
// Fixture (prisma): the demo parent has one linked child, so the spec links
// a second, unrelated student to the same guardian for the run and removes
// the link afterwards. The database URL comes from the environment (the demo
// dev database the dev server also runs on).

const DEMO_PASSWORD = "Faya@2026"
const db = new PrismaClient()

let linkId: string | null = null

async function signIn(page: Page, email: string, next: string) {
  await page.goto(`/login?next=${next}`)
  await page.getByLabel(/email|البريد الإلكتروني/i).fill(email)
  await page.getByLabel(/password|كلمة المرور/i).fill(DEMO_PASSWORD)
  await page.getByTestId("password-login").click()
  await page.waitForURL((url) => url.pathname.startsWith(next), { timeout: 45_000 })
}

async function linkSecondChild() {
  const guardian = await db.guardian.findFirstOrThrow({
    where: { user: { email: "parent@faya.school" } },
    select: { id: true },
  })
  const existing = await db.studentGuardian.findMany({
    where: { guardianId: guardian.id },
    select: { studentId: true },
  })
  const firstChild = await db.student.findFirstOrThrow({
    where: { id: existing[0].studentId },
    select: { id: true, currentClassRoomId: true },
  })
  // A different active student, in another class, not already linked.
  const second = await db.student.findFirstOrThrow({
    where: {
      status: "ACTIVE",
      currentClassRoomId: { not: firstChild.currentClassRoomId ?? "" },
      id: { notIn: existing.map((e) => e.studentId) },
    },
    select: { id: true },
    orderBy: { createdAt: "asc" },
  })
  const link = await db.studentGuardian.create({
    data: { studentId: second.id, guardianId: guardian.id },
    select: { id: true },
  })
  linkId = link.id
  return { secondId: second.id }
}

async function unlinkSecondChild() {
  if (linkId) {
    await db.studentGuardian.deleteMany({ where: { id: linkId } })
    linkId = null
  }
}

test.afterAll(async () => {
  await unlinkSecondChild()
  await db.$disconnect()
})

/** The two-children journey, once per locale. */
async function twoChildrenJourney(page: Page, ar: boolean) {
  try {
    await journey(page, ar)
  } finally {
    await unlinkSecondChild()
  }
}

async function journey(page: Page, ar: boolean) {
  const { secondId } = await linkSecondChild()
  const guardian = await db.guardian.findFirstOrThrow({
    where: { user: { email: "parent@faya.school" } },
    select: { id: true },
  })
  const links = await db.studentGuardian.findMany({
    where: { guardianId: guardian.id },
    include: { student: { select: { fullName: true, fullNameAr: true, studentNo: true } } },
    orderBy: { student: { studentNo: "asc" } },
  })
  expect(links.length).toBeGreaterThanOrEqual(2)
  const first = links[0].student
  const second = links.find((l) => l.studentId === secondId)!.student
  const t = (en: string, arabic: string) => (ar ? arabic : en)
  const nameOf = (s: { fullName: string; fullNameAr: string | null }) => (ar && s.fullNameAr ? s.fullNameAr : s.fullName)

  await signIn(page, "parent@faya.school", "/portal")
  const overview = page.getByTestId("parent-overview")
  await expect(overview).toBeVisible({ timeout: 45_000 })

  // The all-children view stacks one card per child.
  const firstCard = overview.locator("[data-slot='card']", { hasText: nameOf(first) }).first()
  const secondCard = overview.locator("[data-slot='card']", { hasText: nameOf(second) }).first()
  await expect(firstCard).toBeVisible()
  await expect(secondCard).toBeVisible()

  // Permission request from the SECOND card shows the second child.
  await secondCard.getByRole("button", { name: t("New request", "طلب جديد") }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog).toContainText(t("Child", "الابن/الابنة"))
  await expect(dialog).toContainText(nameOf(second))
  await dialog.getByRole("button", { name: t("Cancel", "إلغاء") }).click()
  await expect(dialog).toHaveCount(0)

  // Permission request from the FIRST card still shows the first child.
  await firstCard.getByRole("button", { name: t("New request", "طلب جديد") }).click()
  await expect(page.getByRole("dialog")).toContainText(nameOf(first))
  await page.getByRole("dialog").getByRole("button", { name: t("Cancel", "إلغاء") }).click()

  // Meeting request from the second card is prefilled with the second child.
  await secondCard.getByRole("button", { name: t("Request a meeting", "طلب اجتماع") }).click()
  const meeting = page.getByRole("dialog")
  await expect(meeting.locator("#apt-child")).toContainText(nameOf(second), { timeout: 15_000 })
  await meeting.getByRole("button", { name: t("Cancel", "إلغاء") }).click()
  await expect(meeting).toHaveCount(0)

  // And from the first card: prefilled with the first child.
  await firstCard.getByRole("button", { name: t("Request a meeting", "طلب اجتماع") }).click()
  await expect(page.getByRole("dialog").locator("#apt-child")).toContainText(nameOf(first), { timeout: 15_000 })
  await page.getByRole("dialog").getByRole("button", { name: t("Cancel", "إلغاء") }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
}

test("each child card's meeting and permission buttons act for that child (English)", async ({ page }) => {
  await twoChildrenJourney(page, false)
})

test("each child card's meeting and permission buttons act for that child (Arabic)", async ({ page }) => {
  await page.context().addCookies([{ name: "faya_locale", value: "ar", url: "http://localhost:3000" }])
  await twoChildrenJourney(page, true)
})
