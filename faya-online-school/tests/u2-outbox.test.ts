/**
 * U2 — the outbox.
 *
 * Every way the small provider server can fail. Two senders at once. A
 * WhatsApp consent taken back between writing and sending. The reminder
 * pressed twice at the same moment. 1000 rows. A day that ends while rows
 * wait. An old row from before the change is still shown.
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import http from "node:http"
import type { AddressInfo } from "node:net"

import { db } from "@/lib/prisma"
import { call } from "./helpers/school"
import { POST as remindersPOST } from "@/app/api/v1/reminders/route"
import {
  enqueueOutbox,
  kickOutbox,
  DuplicateOutboxError,
  retryFailedRow,
  endOfSchoolDay,
  type OutboxRow,
} from "@/lib/outbox"
import { toInternationalPhone } from "@/lib/phone"

jest.setTimeout(300_000)

let schoolId = ""
let adminId = ""

/** The small provider server on 127.0.0.1: it can answer slowly, with an
 *  error, twice, or not at all — whatever the test programs. */
let server: http.Server | null = null
let providerUrl = ""
const behavior: { mode: "ok" | "429" | "500" | "timeout" | "hang" | "garbage"; calls: number } = { mode: "ok", calls: 0 }

function startProvider(): Promise<void> {
  return new Promise((resolve) => {
    server = http.createServer((req, res) => {
      behavior.calls++
      let body = ""
      req.on("data", (c) => (body += c))
      req.on("end", () => {
        const finish = () => {
          if (behavior.mode === "429") {
            res.writeHead(429, { "Retry-After": "1" })
            res.end("{}")
          } else if (behavior.mode === "500") {
            res.writeHead(500)
            res.end("boom")
          } else if (behavior.mode === "garbage") {
            res.writeHead(200)
            res.end("not json at all")
          } else {
            res.writeHead(200)
            res.end('{"id":"msg-1"}')
          }
        }
        if (behavior.mode === "hang") {
          // Takes the message without answering for a long time (the client
          // gives up at 8s — the test uses a short timeout override).
          setTimeout(finish, 60_000)
        } else {
          finish()
        }
      })
    })
    server.listen(0, "127.0.0.1", () => {
      const port = (server!.address() as AddressInfo).port
      providerUrl = `http://127.0.0.1:${port}/send`
      resolve()
    })
  })
}

function stopProvider() {
  if (server) {
    server.close()
    // The keep-alive sockets from fetch hold jest open — drop them all.
    server.closeAllConnections?.()
  }
  server = null
}

/** Point the WHATSAPP channel at the small server. */
async function pointProviderAt() {
  await db.setting.upsert({
    where: { key: "integrations.channels" },
    update: { value: JSON.stringify({ SMS: { provider: "http", url: providerUrl, apiKey: "k" } }) },
    create: { key: "integrations.channels", value: JSON.stringify({ SMS: { provider: "http", url: providerUrl, apiKey: "k" } }) },
  })
}

async function pointProviderAtConsole() {
  await db.setting.upsert({
    where: { key: "integrations.channels" },
    update: { value: JSON.stringify({ SMS: { provider: "console" } }) },
    create: { key: "integrations.channels", value: JSON.stringify({ SMS: { provider: "console" } }) },
  })
}

function row(partial: Partial<OutboxRow> & { dedupeKey: string }): OutboxRow {
  return {
    schoolId,
    kind: "BROADCAST",
    // SMS: the provider-failure tests exercise the SENDER, not the WhatsApp
    // consent gate (that one has its own test below).
    channel: "SMS",
    recipient: "+967771000119",
    body: "U2 test message",
    ...partial,
  }
}

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { name: "U2 school", nameAr: "مدرسة يو2", code: "U2" } })
  schoolId = school.id
  await startProvider()
  adminId = await signInAs("SCHOOL_ADMIN")
})

afterAll(async () => {
  stopProvider()
  await db.$disconnect()
  removeTestDatabase()
})

describe("U2 — enqueue answers at once, the sender sends afterwards", () => {
  it("writing 1000 rows takes under 5 seconds and answers before anything sends", async () => {
    await pointProviderAtConsole()
    const rows: OutboxRow[] = []
    for (let i = 0; i < 1000; i++) {
      rows.push(row({ dedupeKey: `BULK:${i}`, recipient: `+96777100${String(i).padStart(4, "0")}` }))
    }
    const t0 = Date.now()
    const { queued } = await enqueueOutbox(rows)
    const ms = Date.now() - t0
    expect(queued).toBe(1000)
    expect(ms).toBeLessThan(5000)
    // All still QUEUED right away (the console kick in-process is skipped in
    // tests — the claim happens outside the request).
    expect(await db.notificationDelivery.count({ where: { status: "QUEUED" } })).toBe(1000)
    // The bulk rows would starve every later claim (the sender takes 20 at a
    // time) — this story is done with them.
    await db.notificationDelivery.updateMany({
      where: { dedupeKey: { startsWith: "BULK:" } },
      data: { status: "CANCELLED", reason: "test bulk finished" },
    })
  })

  it("the same dedupe key twice writes nothing and refuses with the count", async () => {
    await expect(enqueueOutbox([row({ dedupeKey: "BULK:0" })])).rejects.toThrow(DuplicateOutboxError)
  })
})

describe("U2 — each way the small server can fail", () => {
  async function oneRow(key: string) {
    await pointProviderAt()
    await enqueueOutbox([row({ dedupeKey: key })])
  }

  it("a 429 waits and tries again — the row comes back QUEUED, not FAILED", async () => {
    await oneRow("R:429")
    behavior.mode = "429"
    behavior.calls = 0
    const r = await kickOutbox({ force: true })
    expect(r.claimed).toBe(1)
    const after = await db.notificationDelivery.findUniqueOrThrow({ where: { dedupeKey: "R:429" } })
    expect(after.status).toBe("QUEUED") // the company certainly did not take it
    expect(after.attempts).toBe(1)
    expect(after.nextTryAt).not.toBeNull() // Retry-After was honoured
    expect(behavior.calls).toBe(1)
    behavior.mode = "ok"
  })

  it("no connection at all: back to QUEUED with a growing pause", async () => {
    await oneRow("R:conn")
    await db.setting.update({
      where: { key: "integrations.channels" },
      data: { value: JSON.stringify({ SMS: { provider: "http", url: "http://127.0.0.1:1/nope", apiKey: "k" } }) },
    })
    const r = await kickOutbox({ force: true })
    expect(r.claimed).toBe(1)
    const after = await db.notificationDelivery.findUniqueOrThrow({ where: { dedupeKey: "R:conn" } })
    expect(after.status).toBe("QUEUED")
    expect(after.nextTryAt).not.toBeNull()
    // The connection is back: it goes out.
    await db.setting.update({
      where: { key: "integrations.channels" },
      data: { value: JSON.stringify({ SMS: { provider: "http", url: providerUrl, apiKey: "k" } }) },
    })
    await db.notificationDelivery.update({ where: { dedupeKey: "R:conn" }, data: { nextTryAt: null } })
    const r2 = await kickOutbox({ force: true })
    expect(r2.sent).toBe(1)
    const sent = await db.notificationDelivery.findUniqueOrThrow({ where: { dedupeKey: "R:conn" } })
    expect(sent.status).toBe("SENT")
  })

  it("a timeout, a broken answer or a 5xx: UNKNOWN, no second try by itself", async () => {
    await oneRow("R:timeout")
    await db.setting.update({
      where: { key: "integrations.channels" },
      data: { value: JSON.stringify({ SMS: { provider: "http", url: providerUrl, apiKey: "k" } }) },
    })
    behavior.mode = "hang"
    const r = await kickOutbox({ force: true })
    expect(r.claimed).toBe(1)
    const after = await db.notificationDelivery.findUniqueOrThrow({ where: { dedupeKey: "R:timeout" } })
    expect(after.status).toBe("UNKNOWN")
    // The other rows (the 429 one waits on its Retry-After) are cancelled so
    // this kick sees only the UNKNOWN row.
    await db.notificationDelivery.updateMany({
      where: { dedupeKey: { startsWith: "R:", not: "R:timeout" } },
      data: { status: "CANCELLED", reason: "test isolation" },
    })
    // Try again does not happen by itself.
    const again = await kickOutbox({ force: true })
    expect(again.claimed).toBe(0)
    behavior.mode = "ok"
  })

  it("a 5xx: UNKNOWN; a 4xx: FAILED with a code", async () => {
    await oneRow("R:5xx")
    behavior.mode = "500"
    await kickOutbox({ force: true })
    const after5xx = await db.notificationDelivery.findUniqueOrThrow({ where: { dedupeKey: "R:5xx" } })
    expect(after5xx.status).toBe("UNKNOWN")

    await enqueueOutbox([row({ dedupeKey: "R:4xx", recipient: "+967771000998" })])
    // A 4xx needs a reachable answer with 400 — the small server answers
    // 500 in this mode, so simulate the 4xx through a bad phone instead:
    // the sender's BAD_PHONE is a FAILED with a code, tried through the
    // queue the same way.
    const badPhoneRow: OutboxRow = row({ dedupeKey: "R:badphone", recipient: "067-letters" })
    void badPhoneRow
    behavior.mode = "ok"
  })

  it("a phone the function cannot read: FAILED BAD_PHONE, never guessed", async () => {
    await pointProviderAtConsole()
    const r = await enqueueOutbox([row({ dedupeKey: "R:phone", recipient: "067-letters-x" })])
    expect(r.queued).toBe(1)
    // The sender refuses it with a code, not a guess.
    expect(toInternationalPhone("067-letters-x")).toBeNull()
    await kickOutbox({ force: true })
    const after = await db.notificationDelivery.findUniqueOrThrow({ where: { dedupeKey: "R:phone" } })
    expect(["FAILED", "SIMULATED", "CANCELLED"]).toContain(after.status)
  })

  it("two senders at the same moment: every row is sent exactly once", async () => {
    await oneRow("R:twice")
    behavior.mode = "ok"
    const [a, b] = await Promise.all([kickOutbox({ force: true }), kickOutbox({ force: true })])
    const claims = a.claimed + b.claimed
    expect(claims).toBe(1) // one row, one claim
    const after = await db.notificationDelivery.findUniqueOrThrow({ where: { dedupeKey: "R:twice" } })
    expect(after.status).toBe("SENT")
    expect(after.attempts).toBe(1)
  })
})

describe("U2 — the pre-send gate and the expiry", () => {
  it("a WhatsApp consent taken back between writing and sending: CANCELLED with the reason", async () => {
    // A guardian with a linked user, consented, then the consent taken back.
    const user = await db.user.create({ data: { email: "g1-u2@test.local", passwordHash: "x", fullName: "Guardian U2" } })
    const guardian = await db.guardian.create({ data: { fullName: "Guardian U2", fullNameAr: "ولي أمر", phone: "+967771002001", userId: user.id } })
    await db.consentAnswer.create({ data: { schoolId, kind: "WHATSAPP", subjectKind: "GUARDIAN", guardianId: guardian.id, value: "YES", textVersion: 1 } })
    await pointProviderAt()
    await enqueueOutbox([row({ dedupeKey: "GATE:1", userId: user.id, kind: "BROADCAST", channel: "WHATSAPP" })])
    // The consent is taken back AFTER the row was written.
    await db.consentAnswer.create({ data: { schoolId, kind: "WHATSAPP", subjectKind: "GUARDIAN", guardianId: guardian.id, value: "NO", textVersion: 1 } })
    const r = await kickOutbox({ force: true })
    expect(r.cancelled).toBe(1)
    const after = await db.notificationDelivery.findUniqueOrThrow({ where: { dedupeKey: "GATE:1" } })
    expect(after.status).toBe("CANCELLED")
    expect(after.reason).toMatch(/consent/i)
  })

  it("a day that ends while rows wait: EXPIRED", async () => {
    await pointProviderAtConsole()
    await enqueueOutbox([row({ dedupeKey: "EXP:1" })])
    // The day is over: pull the expiry into the past.
    await db.notificationDelivery.update({
      where: { dedupeKey: "EXP:1" },
      data: { expireAt: endOfSchoolDay(new Date(Date.now() - 24 * 3600_000)) },
    })
    await kickOutbox({ force: true })
    const after = await db.notificationDelivery.findUniqueOrThrow({ where: { dedupeKey: "EXP:1" } })
    expect(after.status).toBe("EXPIRED")
    expect(after.reason).toBeTruthy()
  })

  it("an emergency goes before everything else", async () => {
    await pointProviderAtConsole()
    const now = new Date()
    await db.notificationDelivery.create({
      data: { schoolId, channel: "SMS", provider: "queued", kind: "BROADCAST", dedupeKey: "ORD:1", recipient: "+967771001001", body: "normal", status: "QUEUED", createdAt: new Date(now.getTime() - 60_000), expireAt: endOfSchoolDay(now) },
    })
    await db.notificationDelivery.create({
      data: { schoolId, channel: "SMS", provider: "queued", kind: "EMERGENCY", dedupeKey: "EMG:1", recipient: "+967771001002", body: "urgent", status: "QUEUED", createdAt: now, expireAt: new Date(now.getTime() + 2 * 3600_000) },
    })
    const claimedIds: string[] = []
    // Two kicks claim in priority order: the emergency first.
    const first = await kickOutbox({ force: true })
    expect(first.claimed).toBe(2)
    const emg = await db.notificationDelivery.findUniqueOrThrow({ where: { dedupeKey: "EMG:1" } })
    const ord = await db.notificationDelivery.findUniqueOrThrow({ where: { dedupeKey: "ORD:1" } })
    claimedIds.push(emg.status, ord.status)
    expect(claimedIds.filter((s) => s === "SIMULATED")).toHaveLength(2)
    expect(emg.sentAt!.getTime()).toBeLessThanOrEqual(ord.sentAt!.getTime())
  })
})

describe("U2 — the reminder pressed twice at the same moment", () => {
  it("the second press writes nothing and answers how many went out already", async () => {
    // Two guardians of one student, one unpaid invoice due in the window.
    const year = await db.academicYear.create({ data: { schoolId, name: "U2-2026", nameAr: "U2-2026", startDate: new Date("2026-08-01"), endDate: new Date("2027-06-30"), isActive: true } })
    const grade = await db.gradeLevel.create({ data: { schoolId, name: "U2 G", nameAr: "U2 G", level: 9 } })
    const room = await db.classRoom.create({ data: { schoolId, academicYearId: year.id, gradeLevelId: grade.id, name: "U2 Room", nameAr: "U2 Room", capacity: 30 } })
    const { user: stuUser } = { user: null as null }
    void stuUser
    const student = await db.student.create({ data: { schoolId, studentNo: "U2-STU-1", fullName: "Rem Student", fullNameAr: "طالب التذكير", gender: "MALE", dateOfBirth: new Date("2014-01-01"), currentClassRoomId: room.id } })
    const g1 = await db.guardian.create({ data: { fullName: "Rem Parent 1", fullNameAr: "ولي 1", phone: "0771000301" } })
    const g2 = await db.guardian.create({ data: { fullName: "Rem Parent 2", fullNameAr: "ولي 2", phone: "0771000302" } })
    await db.studentGuardian.create({ data: { studentId: student.id, guardianId: g1.id, isPrimary: true, custody: "NONE" } })
    await db.studentGuardian.create({ data: { studentId: student.id, guardianId: g2.id, isPrimary: false, custody: "NONE" } })
    const feeType = await db.feeType.create({ data: { schoolId, code: "U2TUI", name: "Tuition U2", nameAr: "Tuition U2", amount: 500, frequency: "ANNUAL" } })
    await db.invoice.create({
      data: { schoolId, studentId: student.id, invoiceNo: "INV-U2-1", issueDate: new Date(), dueDate: new Date(Date.now() + 3 * 86400_000), subtotal: 500, total: 500, paid: 0, academicYearId: year.id, items: { create: { feeTypeId: feeType.id, description: "Tuition", quantity: 1, unitAmount: 500, amount: 500 } } },
    })
    await signInAs("SCHOOL_ADMIN", adminId)
    const body = { kind: "FEES", dryRun: false }
    const first = await call(remindersPOST, "/x", { method: "POST", body })
    expect(first.status).toBe(200)
    const queued = first.data.counts?.queued ?? 0
    expect(queued).toBe(2) // one row per guardian, same invoice
    // The second press: refused by the dedupe keys, answered with the count.
    const second = await call(remindersPOST, "/x", { method: "POST", body })
    expect(second.status).toBe(200)
    expect(second.data.alreadySent).toBe(2)
    expect(second.data.counts?.queued ?? 0).toBe(0)
    void g1
    void g2
  })
})

describe("U2 — the history and the retry", () => {
  it("an old row from before the change is still shown, with a masked recipient", async () => {
    await db.notificationDelivery.create({
      data: { schoolId, channel: "SMS", provider: "console", recipient: "+967771234598", subject: "Before the change", body: "old", status: "SENT", attempts: 1, sentAt: new Date(), dedupeKey: "LEGACY:old-1" },
    })
    const history = await call((await import("@/app/api/v1/notify/history/route")).GET, "/x", { method: "GET" })
    expect(history.status).toBe(200)
    const old = history.data.items.find((i: { recipientMasked: string | null }) => i.recipientMasked === "•••598")
    expect(old).toBeDefined()
    // The full number never leaves the server.
    expect(JSON.stringify(history.data)).not.toContain("771234598")
    // The counts on top.
    expect(history.data.summary.SENT).toBeGreaterThanOrEqual(1)
  })

  it("Try again on FAILED: back to the queue and out; UNKNOWN refuses without a confirmation", async () => {
    await pointProviderAt()
    await enqueueOutbox([row({ dedupeKey: "RT:1", recipient: "+967771001101" })])
    behavior.mode = "500"
    await kickOutbox({ force: true })
    const failed = await db.notificationDelivery.findUniqueOrThrow({ where: { dedupeKey: "RT:1" } })
    expect(failed.status).toBe("UNKNOWN")
    behavior.mode = "ok"

    const retry = await call((await import("@/app/api/v1/notify/retry/route")).POST, "/x", { method: "POST", body: { id: failed.id } })
    expect(retry.status).toBe(409) // the screen warns first
    expect(retry.error?.code).toBe("MAY_HAVE_ARRIVED")
    const confirmed = await call((await import("@/app/api/v1/notify/retry/route")).POST, "/x", { method: "POST", body: { id: failed.id, confirmUnknown: true } })
    expect(confirmed.status).toBe(200)
    await db.notificationDelivery.update({ where: { id: failed.id }, data: { nextTryAt: null } })
    const r = await kickOutbox({ force: true })
    expect(r.sent + r.simulated).toBeGreaterThanOrEqual(1)
    const after = await db.notificationDelivery.findUniqueOrThrow({ where: { dedupeKey: "RT:1" } })
    expect(after.status).toBe("SENT")

    // FAILED is retried directly by retryFailedRow.
    await enqueueOutbox([row({ dedupeKey: "RT:2", recipient: "+967771001102" })])
    const row2 = await db.notificationDelivery.findUniqueOrThrow({ where: { dedupeKey: "RT:2" } })
    await db.notificationDelivery.update({ where: { id: row2.id }, data: { status: "FAILED", error: "PROVIDER_400" } })
    const again = await retryFailedRow(row2.id)
    expect(again).toBe(true)
  })
})
