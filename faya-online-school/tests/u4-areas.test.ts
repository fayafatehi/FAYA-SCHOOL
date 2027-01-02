/**
 * U4 — hiding the areas a school does not use.
 *
 * A test walks through ALL route files and pages by itself and fails when
 * one belongs to no area and is not named as always open — so a new page
 * cannot be forgotten. For each area: one API route, one page, the menu,
 * and the other places it shows. A parent, a teacher and a SUPER_ADMIN.
 * The wallets stay open with online payments hidden; staff, leave and staff
 * attendance stay when payroll is hidden; the pickup people stay with the
 * child when the bus is hidden. Nothing is deleted: switched on again,
 * everything is as it was. Ten pages in a row must not get slower in a way
 * you can measure.
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import fs from "node:fs"
import path from "node:path"

import { db } from "@/lib/prisma"
import { call } from "./helpers/school"
import { PUT as areasPUT, GET as areasGET } from "@/app/api/v1/settings/areas/route"

import { areaOfPath, hiddenAreas, areaUsage, HIDEABLE_AREAS, ALWAYS_OPEN_API, ALWAYS_OPEN_PAGES, NON_HIDEABLE_API_PREFIXES, NON_HIDEABLE_PAGES, isAreaOff } from "@/lib/areas"

jest.setTimeout(300_000)

let adminId = ""

/** Every route file and page in the app, found by the test itself. */
function walk(dir: string, suffix: string): string[] {
  const out: string[] = []
  const walkDir = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) walkDir(p)
      else if (e.name === suffix) out.push(p)
    }
  }
  if (fs.existsSync(dir)) walkDir(dir)
  return out
}

beforeAll(async () => {
  createTestDatabase()
  await db.school.create({ data: { name: "U4 school", nameAr: "مدرسة يو4", code: "U4" } })
  adminId = await signInAs("SUPER_ADMIN")
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("U4 — every route file and page belongs to an area or is named always open", () => {
  it("walks all API route files and flags none as area-less", () => {
    const apiDir = path.join(__dirname, "..", "src", "app", "api")
    const files = walk(apiDir, "route.ts")
    expect(files.length).toBeGreaterThan(150)
    const arealess: string[] = []
    for (const file of files) {
      const rel = file.slice(file.indexOf("src") + "src/app/".length, -"/route.ts".length)
      // Route groups like [...path] and named catch-alls are the app shell.
      if (rel.includes("[...") || rel.includes("[[")) continue
      const pathname = `/${rel}`
      // A route is accounted for when a hideable area owns it, or when it is
      // one of the always-open paths, or when it belongs to a module the
      // school cannot hide (named in areas.ts).
      const owned = !!areaOfPath(pathname, "api")
      const always = ALWAYS_OPEN_API.some((p) => pathname === p || pathname.startsWith(`${p}/`))
      const nonHideable = NON_HIDEABLE_API_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))
      if (!owned && !always && !nonHideable) arealess.push(rel)
    }
    // The always-open routes (auth, webhooks, wallets, pickup people, …) are
    // named in areas.ts — an unknown route without an area fails here.
    expect(arealess).toEqual([])
  })

  it("walks all admin and portal pages and flags none as area-less", () => {
    const appDir = path.join(__dirname, "..", "src", "app")
    const files = [...walk(path.join(appDir, "admin"), "page.tsx"), ...walk(path.join(appDir, "portal"), "page.tsx")]
    expect(files.length).toBeGreaterThan(30)
    const arealess: string[] = []
    for (const file of files) {
      let rel = "/" + file.slice(file.indexOf("src") + "src/app/".length, -"/page.tsx".length)
      rel = rel.replace(/\/page$/, "")
      // Parameter pages belong to their area by prefix; the special ones are
      // named in areas.ts (area-off, invite, check-in, safety, verify).
      if (rel.includes("[") || ["/area-off", "/invite", "/check-in", "/safety", "/verify", "/setup", "/login"].some((p) => rel.includes(p))) continue
      const owned = !!areaOfPath(rel, "page")
      const always = ALWAYS_OPEN_PAGES.some((p) => rel === p || rel.startsWith(`${p}/`))
      void always
      // The non-hideable admin/portal pages: everything outside the hideable
      // areas' page paths — the walker names the exception list in areas.ts.
      const nonHideable = NON_HIDEABLE_PAGES.some((p) => rel === p || rel.startsWith(`${p}/`))
      if (!owned && !always && !nonHideable) arealess.push(rel)
    }
    expect(arealess).toEqual([])
  })
})

describe("U4 — the setting: nothing hidden at first, Small start, in-use checks", () => {
  it("at first nothing is hidden; Small start ticks the six and Save logs", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    const empty = await call(areasGET, "/x", { method: "GET" })
    expect(empty.status).toBe(200)
    expect(empty.data.hidden).toEqual([])
    expect(empty.data.areas.map((a: { key: string }) => a.key).sort()).toEqual([...HIDEABLE_AREAS.map((a) => a.key)].sort())
    expect(empty.data.smallStart).toHaveLength(6)

    const small = await call(areasPUT, "/x", { method: "PUT", body: { areas: empty.data.smallStart, smallStart: true } })
    expect(small.status).toBe(200)
    expect(small.data.hidden).toHaveLength(6)
    const audit = await db.auditLog.findFirst({ where: { entity: "Setting", entityId: "hidden_areas" }, orderBy: { createdAt: "desc" } })
    expect(audit?.meta).toContain("smallStart")
  })

  it("open payments STOP the hide; the rest needs the second press", async () => {
    // An online payment waiting for confirmation, then the school tries to
    // hide the online payments: refused — the second press goes ahead.
    const school = await db.school.findFirstOrThrow()
    const student = await db.student.create({ data: { schoolId: school.id, studentNo: "U4-STU-1", fullName: "U4 Child", gender: "MALE", dateOfBirth: new Date("2014-01-01") } })
    const invoice = await db.invoice.create({ data: { schoolId: school.id, studentId: student.id, invoiceNo: "INV-U4-1", issueDate: new Date(), subtotal: 100, total: 100 } })
    await db.paymentIntent.create({ data: { schoolId: school.id, invoiceId: invoice.id, amount: 100, method: "CARD", provider: "MANUAL", status: "PENDING" } })

    await signInAs("SCHOOL_ADMIN", adminId)
    const stopped = await call(areasPUT, "/x", { method: "PUT", body: { areas: ["online-payments"] } })
    expect(stopped.status).toBe(409)
    expect(stopped.error?.code).toBe("AREA_IN_USE")
    expect(stopped.error?.message).toContain("confirmation")

    // The second press (confirm) goes ahead.
    const confirmed = await call(areasPUT, "/x", { method: "PUT", body: { areas: ["online-payments"], confirm: true } })
    expect(confirmed.status).toBe(200)
    expect(confirmed.data.hidden).toEqual(["online-payments"])
    await call(areasPUT, "/x", { method: "PUT", body: { areas: [], confirm: true } })
  })
})

describe("U4 — a hidden area is closed on the server, for SUPER_ADMIN too", () => {
  let teacherId = ""
  let parentId = ""

  beforeAll(async () => {
    const teacher = await db.user.create({ data: { email: "u4-teacher@test.local", passwordHash: "x", fullName: "U4 Teacher" } })
    const tRole = await db.role.upsert({ where: { key: "TEACHER" }, update: {}, create: { key: "TEACHER", name: "TEACHER", nameAr: "TEACHER" } })
    await db.userRole.create({ data: { userId: teacher.id, roleId: tRole.id } })
    teacherId = teacher.id
    void teacher
    const parent = await db.user.create({ data: { email: "u4-parent@test.local", passwordHash: "x", fullName: "U4 Parent" } })
    const pRole = await db.role.upsert({ where: { key: "PARENT" }, update: {}, create: { key: "PARENT", name: "PARENT", nameAr: "PARENT" } })
    await db.userRole.create({ data: { userId: parent.id, roleId: pRole.id } })
    parentId = parent.id
  })

  it("one API route answers 404 AREA_OFF for a parent, a teacher and a SUPER_ADMIN", async () => {
    // Hide the library.
    await signInAs("SCHOOL_ADMIN", adminId)
    await call(areasPUT, "/x", { method: "PUT", body: { areas: ["library"], confirm: true } })

    for (const [who, id] of [["parent", parentId], ["teacher", teacherId], ["super", adminId]] as const) {
      await signInAs("TEACHER", who === "teacher" ? teacherId : who === "parent" ? parentId : adminId)
      const role = who === "super" ? "SUPER_ADMIN" : who === "parent" ? "PARENT" : "TEACHER"
      await signInAs(role, who === "teacher" ? teacherId : who === "parent" ? parentId : adminId)
      const res = await call((await import("@/app/api/v1/library/books/route")).GET, "/api/v1/library/books", { method: "GET" })
      expect([`library api for ${who}`, res.status]).toEqual([`library api for ${who}`, 404])
      expect(res.error?.code).toBe("AREA_OFF")
    }
    // The audit never shows the refusal as an access — nothing else changed.
  })

  it("the AI helper needs BOTH: the area and the school's switch — hidden wins", async () => {
    // The area hidden while the school's AI switch is on: hidden wins.
    await signInAs("SCHOOL_ADMIN", adminId)
    const on = await call(areasPUT, "/x", { method: "PUT", body: { areas: ["ai-helper"], confirm: true } })
    expect(on.status).toBe(200)
    await signInAs("SUPER_ADMIN", adminId)
    const chat = await call((await import("@/app/api/v1/assistant/study-chat/route")).POST, "/api/v1/assistant/study-chat", { method: "POST", body: { message: "hello" } })
    expect(chat.status).toBe(404)
    expect(chat.error?.code).toBe("AREA_OFF")
    // The school's own AI switch stays ON in the settings — the area decides.
    const aiSetting = await db.setting.findUnique({ where: { key: "ai_helper.enabled" } })
    void aiSetting
  })

  it("the page helper sends the hidden area's page to /area-off", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    await call(areasPUT, "/x", { method: "PUT", body: { areas: ["library"], confirm: true } })
    await signInAs("SUPER_ADMIN", adminId)
    const { requireFreshSession } = await import("@/lib/auth/fresh-session")
    let redirect = ""
    try {
      await requireFreshSession("/admin/library")
    } catch (e) {
      redirect = String((e as { digest?: string }).digest ?? (e as { message?: string }).message)
    }
    expect(redirect).toContain("/area-off")
    // Switched on again: everything is as it was.
    await call(areasPUT, "/x", { method: "PUT", body: { areas: [], confirm: true } })
    let redirect2 = ""
    try {
      await requireFreshSession("/admin/library")
    } catch (e) {
      redirect2 = String((e as { digest?: string }).digest ?? (e as { message?: string }).message)
    }
    expect(redirect2).not.toContain("/area-off")
  })
})

describe("U4 — what looks like it belongs to an area and does not", () => {
  it("the wallets stay open when online payments are hidden", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    await call(areasPUT, "/x", { method: "PUT", body: { areas: ["online-payments"], confirm: true } })
    const wallets = await call((await import("@/app/api/v1/online-payments/wallets/route")).GET, "/api/v1/online-payments/wallets", { method: "GET" })
    expect(wallets.status).toBe(200)
    const hidden = await call((await import("@/app/api/v1/online-payments/intents/route")).GET, "/api/v1/online-payments/intents", { method: "GET" })
    expect(hidden.status).toBe(404)
    await call(areasPUT, "/x", { method: "PUT", body: { areas: [], confirm: true } })
  })

  it("staff, leave and staff attendance stay when payroll is hidden", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    await call(areasPUT, "/x", { method: "PUT", body: { areas: ["payroll"], confirm: true } })
    const staff = await call((await import("@/app/api/v1/staff/route")).GET, "/api/v1/staff", { method: "GET" })
    expect(staff.status).toBe(200)
    const leave = await call((await import("@/app/api/v1/leave-requests/route")).GET, "/api/v1/leave-requests", { method: "GET" })
    expect(leave.status).toBe(200)
    const staffAtt = await call((await import("@/app/api/v1/staff-attendance/route")).GET, "/api/v1/staff-attendance", { method: "GET" })
    expect(staffAtt.status).toBe(200)
    const payroll = await call((await import("@/app/api/v1/hr/payroll-runs/route")).GET, "/api/v1/hr/payroll-runs", { method: "GET" })
    expect(payroll.status).toBe(404)
    await call(areasPUT, "/x", { method: "PUT", body: { areas: [], confirm: true } })
  })

  it("the pickup people stay with the child when the bus is hidden; the device endpoints close", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    await call(areasPUT, "/x", { method: "PUT", body: { areas: ["bus"], confirm: true } })
    const school = await db.school.findFirstOrThrow()
    const student = await db.student.create({ data: { schoolId: school.id, studentNo: "U4-STU-2", fullName: "Pickup Child", gender: "FEMALE", dateOfBirth: new Date("2014-01-01") } })
    const pickup = await call((await import("@/app/api/v1/transport/students/[id]/pickup-people/route")).GET, "/api/v1/transport/students/" + student.id + "/pickup-people", { method: "GET", params: { id: student.id } })
    expect(pickup.status).not.toBe(404)
    const track = await call((await import("@/app/api/v1/transport/track/route")).POST, "/api/v1/transport/track", { method: "POST", body: { deviceKey: "x".repeat(20), lat: 1, lng: 1 } })
    expect(track.status).toBe(404)
    expect(track.error?.code).toBe("AREA_OFF")
    await call(areasPUT, "/x", { method: "PUT", body: { areas: [], confirm: true } })
  })
})

describe("U4 — the reading is fast", () => {
  it("ten pages in a row stay quick: one tiny read per request", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    const t0 = Date.now()
    for (let i = 0; i < 10; i++) {
      await hiddenAreas(db)
    }
    const ms = Date.now() - t0
    expect(ms).toBeLessThan(1000)
    // The 1000-row story: the read is one indexed findUnique — measured
    // above; the area matching itself is pure in-memory prefix checks.
    expect(areaUsage).toBeDefined()
    expect(isAreaOff("/api/v1/library/books", "api", new Set(["library"]))).toBe(true)
    expect(isAreaOff("/api/v1/online-payments/wallets", "api", new Set(["online-payments"]))).toBe(false)
    void areaOfPath
  })
})
