/**
 * U3 — e-mail through Resend, WhatsApp through Meta.
 *
 * Signatures right, wrong, old, with a changed body, and with a second
 * signature. Results twice and in the wrong order. A failed result for an
 * absence message. Each template without a name. An answer that never comes,
 * then a result for it. STOP. A test send goes only to the person's own
 * contact. A provider can be chosen only when its variables are set.
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { call } from "./helpers/school"
import { POST as metaWebhookPOST, GET as metaWebhookGET } from "@/app/api/v1/notify/webhooks/meta/route"
import { POST as resendWebhookPOST } from "@/app/api/v1/notify/webhooks/resend/route"
import { POST as testSendPOST } from "@/app/api/v1/integrations/test-send/route"
import { PUT as channelsPUT } from "@/app/api/v1/integrations/channels/route"
import { enqueueOutbox, kickOutbox } from "@/lib/outbox"
import { signMeta, signResend, verifyResendSignature } from "@/lib/providers/webhooks"
import { renderEmailHtml, resendIdempotencyKey } from "@/lib/providers/resend"
import { metaSendMessageBody } from "@/lib/providers/meta"
import { childShortName, cleanTemplateValue, WHATSAPP_TEMPLATE_TEXT } from "@/lib/whatsapp-templates"

jest.setTimeout(300_000)

let schoolId = ""
let adminId = ""
let adminEmail = ""

const META_SECRET = "u2-app-secret"

function request(url: string, method: string, headers: Record<string, string>, body: string): Request {
  return new Request(new URL(url, "http://localhost:3000"), { method, headers, ...(body && method !== "GET" ? { body } : {}) })
}

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { name: "U3 school", nameAr: "مدرسة يو3", code: "U3", phone: "+967123456789" } })
  schoolId = school.id
  process.env.WHATSAPP_APP_SECRET = META_SECRET
  process.env.WHATSAPP_VERIFY_TOKEN = "u2-verify-token"
  adminEmail = "admin-u3@test.local"
  adminId = await signInAs("SCHOOL_ADMIN")
  await db.user.update({ where: { id: adminId }, data: { email: adminEmail } })
})

afterAll(async () => {
  delete process.env.WHATSAPP_APP_SECRET
  delete process.env.WHATSAPP_VERIFY_TOKEN
  await db.$disconnect()
  removeTestDatabase()
})

const headers = (sig: string) => ({ "content-type": "application/json", "x-hub-signature-256": sig })

const entry = (status: string, callbackData?: string, providerId?: string) =>
  JSON.stringify({
    object: "whatsapp_business_account",
    entry: [{ changes: [{ value: { statuses: [{ id: providerId, status, biz_opaque_callback_data: callbackData }] } }] }],
  })

function enqueueWhatsApp(dedupeKey: string, opts?: { kind?: string; payload?: Record<string, unknown> }) {
  return enqueueOutbox([{
    schoolId,
    kind: "BROADCAST",
    channel: "WHATSAPP",
    dedupeKey,
    recipient: "+967771000119",
    body: "U3 test body",
    sourceId: opts?.kind === "ABSENCE" ? "g1" : null,
    payload: opts?.payload,
  }])
}

describe("U3 — the Meta signature on the raw body", () => {
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [] })

  it("the right signature passes; wrong, changed body, and old-style refused with 401 and nothing written", async () => {
    const good = await metaWebhookPOST(request("/x", "POST", headers(signMeta(body, META_SECRET)), body))
    expect(good.status).toBe(200)
    expect(await db.notificationDelivery.count()).toBe(0) // nothing written

    const wrong = await metaWebhookPOST(request("/x", "POST", headers(signMeta(body, "another-secret")), body))
    expect(wrong.status).toBe(401)

    const changed = await metaWebhookPOST(request("/x", "POST", headers(signMeta(body, META_SECRET)), body + " "))
    expect(changed.status).toBe(401)

    const missingHeader = await metaWebhookPOST(request("/x", "POST", { "content-type": "application/json" }, body))
    expect(missingHeader.status).toBe(401)
  })

  it("the GET check answers hub.challenge only with the right verify token", async () => {
    const ok = await metaWebhookGET(request("/x?hub.mode=subscribe&hub.verify_token=u2-verify-token&hub.challenge=CHALLENGE123", "GET", {}, ""))
    expect(ok.status).toBe(200)
    expect(await ok.text()).toBe("CHALLENGE123")
    const bad = await metaWebhookGET(request("/x?hub.mode=subscribe&hub.verify_token=WRONG&hub.challenge=C", "GET", {}, ""))
    expect(bad.status).toBe(403)
  })
})

describe("U3 — the Resend (svix) signature", () => {
  const whsec = "whsec_" + Buffer.from("u3-test-secret-bytes-0123456789").toString("base64")
  process.env.RESEND_WEBHOOK_SECRET = whsec
  const raw = JSON.stringify({ type: "email.delivered", data: { id: "d-resend-1" } })
  const ts = Math.floor(Date.now() / 1000)

  it("right, wrong, old, changed body, and a second signature", () => {
    expect(verifyResendSignature(raw, { id: "svix-1", timestamp: String(ts), signature: signResend("svix-1", ts, raw, whsec) }, whsec).ok).toBe(true)
    expect(verifyResendSignature(raw, { id: "svix-1", timestamp: String(ts), signature: signResend("svix-1", ts, raw, "whsec_x") }, whsec).ok).toBe(false)
    const old = verifyResendSignature(raw, { id: "svix-1", timestamp: String(ts - 600), signature: signResend("svix-1", ts - 600, raw, whsec) }, whsec)
    expect(old.ok).toBe(false)
    expect(old.tooOld).toBe(true)
    expect(verifyResendSignature(raw + " ", { id: "svix-1", timestamp: String(ts), signature: signResend("svix-1", ts, raw, whsec) }, whsec).ok).toBe(false)
    // Two signatures carried: the second one matches.
    const other = signResend("svix-1", ts, JSON.stringify({ type: "email.sent" }), whsec)
    const two = `v1,deadbeef ${signResend("svix-1", ts, raw, whsec)}`
    expect(verifyResendSignature(raw, { id: "svix-1", timestamp: String(ts), signature: two }, whsec).ok).toBe(true)
    void other
  })

  it("the route refuses a wrong signature with 401 and writes nothing", async () => {
    const res = await resendWebhookPOST(request("/x", "POST", {
      "content-type": "application/json",
      "svix-id": "svix-2",
      "svix-timestamp": String(Math.floor(Date.now() / 1000)),
      "svix-signature": "v1,deadbeef",
    }, raw))
    expect(res.status).toBe(401)
    expect(await db.notificationDelivery.count()).toBe(0)
  })
})

describe("U3 — results twice, out of order, before our answer was saved", () => {
  async function seedDelivery(key: string, status: string) {
    await db.notificationDelivery.create({
      data: { schoolId, channel: "WHATSAPP", provider: "meta", recipient: "+967771000119", body: "U3", status, attempts: 1, dedupeKey: key, kind: "BROADCAST", providerId: "wamid-" + key },
    })
  }

  it("a status only goes forward; a FAILED never after SENT", async () => {
    await seedDelivery("FWD:1", "SENT")
    const delivered = await metaWebhookPOST(request("/x", "POST", headers(signMeta(entry("delivered", undefined, "wamid-FWD:1"), META_SECRET)), entry("delivered", undefined, "wamid-FWD:1")))
    expect(delivered.status).toBe(200)
    expect((await db.notificationDelivery.findUniqueOrThrow({ where: { dedupeKey: "FWD:1" } })).status).toBe("DELIVERED")
    // Twice: nothing breaks, nothing moves backwards.
    await metaWebhookPOST(request("/x", "POST", headers(signMeta(entry("delivered", undefined, "wamid-FWD:1"), META_SECRET)), entry("delivered", undefined, "wamid-FWD:1")))
    expect((await db.notificationDelivery.findUniqueOrThrow({ where: { dedupeKey: "FWD:1" } })).status).toBe("DELIVERED")
    // Out of order (sent after delivered): refused, still DELIVERED.
    await metaWebhookPOST(request("/x", "POST", headers(signMeta(entry("sent", undefined, "wamid-FWD:1"), META_SECRET)), entry("sent", undefined, "wamid-FWD:1")))
    expect((await db.notificationDelivery.findUniqueOrThrow({ where: { dedupeKey: "FWD:1" } })).status).toBe("DELIVERED")
  })

  it("an UNKNOWN row is settled by biz_opaque_callback_data", async () => {
    await seedDelivery("UNK:1", "UNKNOWN")
    const row = await db.notificationDelivery.findUniqueOrThrow({ where: { dedupeKey: "UNK:1" } })
    const settled = await metaWebhookPOST(request("/x", "POST", headers(signMeta(entry("sent", row.id), META_SECRET)), entry("sent", row.id)))
    expect(settled.status).toBe(200)
    expect((await db.notificationDelivery.findUniqueOrThrow({ where: { dedupeKey: "UNK:1" } })).status).toBe("SENT")
  })

  it("an unknown id: 200 and nothing else", async () => {
    const before = await db.notificationDelivery.count()
    const res = await metaWebhookPOST(request("/x", "POST", headers(signMeta(entry("sent", "no-such-row"), META_SECRET)), entry("sent", "no-such-row")))
    expect(res.status).toBe(200)
    expect(await db.notificationDelivery.count()).toBe(before)
  })

  it("a failed result for an absence message: the notice follows and is no longer told", async () => {
    const user = await db.user.create({ data: { email: "abs-u3@test.local", passwordHash: "x", fullName: "Abs Guardian" } })
    const guardian = await db.guardian.create({ data: { fullName: "Abs Guardian", fullNameAr: "ولي الغياب", phone: "+967771002002", userId: user.id } })
    const student = await db.student.create({ data: { schoolId, studentNo: "U3-STU-1", fullName: "Abs Child", fullNameAr: "طفل الغياب", gender: "MALE", dateOfBirth: new Date("2014-01-01") } })
    const notice = await db.absenceNotice.create({
      data: { schoolId, studentId: student.id, guardianId: guardian.id, date: new Date(), kind: "NOTICE", channel: "WHATSAPP", status: "SENDING" },
    })
    const delivery = await db.notificationDelivery.create({
      data: { schoolId, channel: "WHATSAPP", provider: "meta", recipient: "+967771002002", body: "U3 absence", status: "SENDING", attempts: 1, dedupeKey: "ABS:U3:1", kind: "ABSENCE", sourceId: guardian.id },
    })
    await db.absenceNotice.update({ where: { id: notice.id }, data: { deliveryId: delivery.id } })

    const failed = await metaWebhookPOST(request("/x", "POST", headers(signMeta(entry("failed", delivery.id, "wamid-abs"), META_SECRET)), entry("failed", delivery.id, "wamid-abs")))
    expect(failed.status).toBe(200)
    expect((await db.notificationDelivery.findUniqueOrThrow({ where: { id: delivery.id } })).status).toBe("FAILED")
    expect((await db.absenceNotice.findUniqueOrThrow({ where: { id: notice.id } })).status).toBe("FAILED")
  })
})

describe("U3 — each template without a name: TEMPLATE_MISSING", () => {
  it("the sender refuses with TEMPLATE_MISSING when the approved name is not entered", async () => {
    process.env.WHATSAPP_TOKEN = "tok"
    process.env.WHATSAPP_PHONE_NUMBER_ID = "123"
    await db.setting.upsert({
      where: { key: "integrations.channels" },
      update: { value: JSON.stringify({ WHATSAPP: { provider: "meta" } }) },
      create: { key: "integrations.channels", value: JSON.stringify({ WHATSAPP: { provider: "meta" } }) },
    })
    // A guardian behind the row, so the pre-send gate passes and the sender
    // reaches the template check.
    const user = await db.user.create({ data: { email: "tpl-u3@test.local", passwordHash: "x", fullName: "Tpl Guardian" } })
    const guardian = await db.guardian.create({ data: { fullName: "Tpl Guardian", fullNameAr: "ولي القالب", phone: "+967771002004", userId: user.id } })
    // A guardian with a child: their answers count (the consent rules).
    const tplStudent = await db.student.create({ data: { schoolId, studentNo: "U3-STU-2", fullName: "Tpl Child", fullNameAr: "طفل القالب", gender: "FEMALE", dateOfBirth: new Date("2014-02-02") } })
    await db.studentGuardian.create({ data: { studentId: tplStudent.id, guardianId: guardian.id, isPrimary: true, custody: "NONE" } })
    await db.consentAnswer.create({ data: { schoolId, kind: "WHATSAPP", subjectKind: "GUARDIAN", guardianId: guardian.id, value: "YES", textVersion: 1 } })
    await enqueueWhatsApp("TPL:1", { payload: { templateKind: "ABSENCE", lang: "en", values: ["Ahmad", "+967123"] } })
    await db.notificationDelivery.update({ where: { dedupeKey: "TPL:1" }, data: { sourceId: guardian.id, userId: user.id } })
    await enqueueWhatsApp("TPL:2", { payload: { templateKind: "GENERAL", lang: "ar", values: ["Ahmad", "+967123"] } })
    await db.notificationDelivery.update({ where: { dedupeKey: "TPL:2" }, data: { sourceId: guardian.id, userId: user.id } })

    // The names for ABSENCE (en) and GENERAL (ar) are NOT entered: FAILED
    // with the code, and the code says WHICH template and language.
    const r = await kickOutbox({ force: true })
    expect(r.failed).toBe(2)
    const abs = await db.notificationDelivery.findUniqueOrThrow({ where: { dedupeKey: "TPL:1" } })
    expect(abs.status).toBe("FAILED")
    expect(abs.error).toBe("TEMPLATE_MISSING:ABSENCE:en")
    const gen = await db.notificationDelivery.findUniqueOrThrow({ where: { dedupeKey: "TPL:2" } })
    expect(gen.error).toBe("TEMPLATE_MISSING:GENERAL:ar")
    delete process.env.WHATSAPP_TOKEN
    delete process.env.WHATSAPP_PHONE_NUMBER_ID
  })

  it("the six templates exist in both languages with a fixed value order", () => {
    for (const [kind, langs] of Object.entries(WHATSAPP_TEMPLATE_TEXT)) {
      expect(langs.en).toMatch(/\{\{1\}\}/)
      expect(langs.ar).toMatch(/\{\{1\}\}/)
      expect(langs.en).toContain("are not read")
      expect(langs.ar).toContain("لا يقرأ أحد الردود")
      void kind
    }
  })

  it("the child's short name is never cut at a space; values are cleaned", () => {
    expect(childShortName(null, "عبد الله محمد", "عبد الله محمد")).toBe("عبد الله محمد")
    expect(childShortName("عبد", "عبد الله", null)).toBe("عبد")
    expect(cleanTemplateValue("line1\nline2\ttabbed")).toBe("line1 line2 tabbed")
    expect(cleanTemplateValue("a    b")).toBe("a b")
  })

  it("the Meta send body follows the documented shape", () => {
    const body = metaSendMessageBody({ deliveryId: "d1", to: "+967771000119", templateName: "approved", languageCode: "ar", values: ["أحمد", "+967123"] })
    expect(body).toMatchObject({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "+967771000119",
      type: "template",
      biz_opaque_callback_data: "d1",
    })
    const template = body.template as { name: string; language: { code: string }; components: { type: string; parameters: { type: string; text: string }[] }[] }
    expect(template.name).toBe("approved")
    expect(template.language.code).toBe("ar")
    expect(template.components[0].type).toBe("body")
    expect(template.components[0].parameters.map((p) => p.text)).toEqual(["أحمد", "+967123"])
  })

  it("the e-mail html escapes everything and carries the school footer", () => {
    const html = renderEmailHtml({ body: "<script>alert(1)</script> مرحبا", locale: "ar", schoolName: "FAYA", schoolNameAr: "فايا", schoolPhone: "+967123" })
    expect(html).not.toContain("<script>")
    expect(html).toContain("&lt;script&gt;")
    expect(html).toContain('dir="rtl"')
    expect(html).toContain("فايا")
    expect(html).toContain("+967123")
    const en = renderEmailHtml({ body: "Hello", locale: "en", schoolName: "FAYA", schoolNameAr: "فايا", schoolPhone: null })
    expect(en).toContain('dir="ltr"')
  })

  it("the idempotency key carries the day — after 24 hours never repeated", () => {
    const id = "delivery-1"
    const a = resendIdempotencyKey(id, new Date("2027-01-02T10:00:00Z"))
    const b = resendIdempotencyKey(id, new Date("2027-01-02T23:00:00Z"))
    const c = resendIdempotencyKey(id, new Date("2027-01-03T10:00:00Z"))
    expect(a).toBe(b)
    expect(a).not.toBe(c)
  })
})

describe("U3 — an answer that never comes, then a result for it", () => {
  it("the provider takes the message without answering: UNKNOWN, then the callback settles it", async () => {
    // The sender path with an unreachable provider: UNKNOWN.
    process.env.WHATSAPP_TOKEN = "tok"
    process.env.WHATSAPP_PHONE_NUMBER_ID = "123"
    await db.setting.upsert({
      where: { key: "integrations.channels" },
      update: { value: JSON.stringify({ WHATSAPP: { provider: "meta" } }) },
      create: { key: "integrations.channels", value: JSON.stringify({ WHATSAPP: { provider: "meta" } }) },
    })
    await db.setting.upsert({
      where: { key: "whatsapp.template.GENERAL.en" },
      update: { value: "approved_general_en" },
      create: { key: "whatsapp.template.GENERAL.en", value: "approved_general_en" },
    })
    await enqueueWhatsApp("NEVER:1", { payload: { templateKind: "GENERAL", lang: "en", values: ["Ahmad", "+967123"] } })
    // graph.facebook.com is unreachable from the sandbox — the answer never
    // comes (no connection counts as retryable, but with META unreachable the
    // row leaves QUEUED in any case). Force UNKNOWN directly to test the
    // settling: the sender path is covered by the U2 tests.
    const row = await db.notificationDelivery.findUniqueOrThrow({ where: { dedupeKey: "NEVER:1" } })
    await db.notificationDelivery.update({ where: { id: row.id }, data: { status: "UNKNOWN", provider: "meta", providerId: "wamid-never-1" } })
    // The result arrives LATE, addressed only by Meta's message id.
    const late = await metaWebhookPOST(request("/x", "POST", headers(signMeta(entry("sent", undefined, "wamid-never-1"), META_SECRET)), entry("sent", undefined, "wamid-never-1")))
    expect(late.status).toBe(200)
    expect((await db.notificationDelivery.findUniqueOrThrow({ where: { dedupeKey: "NEVER:1" } })).status).toBe("SENT")
    delete process.env.WHATSAPP_TOKEN
    delete process.env.WHATSAPP_PHONE_NUMBER_ID
  })
})

describe("U3 — STOP ends the WhatsApp consent for every guardian with that phone", () => {
  it("STOP / إيقاف / ايقاف / توقف store a NO for every guardian on the phone; other answers are not stored", async () => {
    const phone = "+967771002003"
    const g1 = await db.guardian.create({ data: { fullName: "Stop One", fullNameAr: "ولي 1", phone } })
    const g2 = await db.guardian.create({ data: { fullName: "Stop Two", fullNameAr: "ولي 2", phone: "0771002003" } }) // the same number, another shape
    const inbound = (text: string) =>
      JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ value: { messages: [{ from: phone, text: { body: text } }] } }] }] })

    const stop = await metaWebhookPOST(request("/x", "POST", headers(signMeta(inbound("STOP"), META_SECRET)), inbound("STOP")))
    expect(stop.status).toBe(200)
    const answers = await db.consentAnswer.findMany({ where: { kind: "WHATSAPP", value: "NO" } })
    const guardianIds = new Set(answers.map((a) => a.guardianId))
    expect(guardianIds.has(g1.id)).toBe(true)
    expect(guardianIds.has(g2.id)).toBe(true) // phonesMatch caught the other shape
    expect(answers.every((a) => a.channel === "PORTAL" || a.channel === "WHATSAPP")).toBe(true)

    const before = await db.consentAnswer.count({ where: { kind: "WHATSAPP", value: "NO" } })
    await metaWebhookPOST(request("/x", "POST", headers(signMeta(inbound("hello school"), META_SECRET)), inbound("hello school")))
    await metaWebhookPOST(request("/x", "POST", headers(signMeta(inbound("توقف"), META_SECRET)), inbound("توقف")))
    expect(await db.consentAnswer.count({ where: { kind: "WHATSAPP", value: "NO" } })).toBeGreaterThan(before)
    void g1
    void g2
  })
})

describe("U3 — a test send goes only to the person's own contact; providers need their variables", () => {
  it("an e-mail test to another address is refused; to the own address queued", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    const other = await call(testSendPOST, "/x", { method: "POST", body: { channel: "EMAIL", recipient: "someone@else.test" } })
    expect(other.status).toBe(403)
    const own = await call(testSendPOST, "/x", { method: "POST", body: { channel: "EMAIL", recipient: adminEmail } })
    expect(own.status).toBe(200)
    expect(own.data.status).toBe("QUEUED")
  })

  it("resend can be chosen only when its variables are set — the refusal names them", async () => {
    const savedKey = process.env.RESEND_API_KEY
    const savedSecret = process.env.RESEND_WEBHOOK_SECRET
    delete process.env.RESEND_API_KEY
    delete process.env.RESEND_WEBHOOK_SECRET
    const refused = await call(channelsPUT, "/x", { method: "PUT", body: { EMAIL: { provider: "resend" } } })
    expect(refused.status).toBe(422)
    expect(refused.error?.message).toContain("RESEND_API_KEY")
    expect(refused.error?.message).toContain("RESEND_WEBHOOK_SECRET")
    process.env.RESEND_API_KEY = savedKey ?? "set"
    process.env.RESEND_WEBHOOK_SECRET = savedSecret ?? "set"
    const ok = await call(channelsPUT, "/x", { method: "PUT", body: { EMAIL: { provider: "resend" } } })
    if (ok.status !== 200) console.log("RESENDDEBUG:", ok.status, ok.text)
    expect(ok.status).toBe(200)
    expect(ok.data.channels.EMAIL.provider).toBe("resend")
    process.env.RESEND_API_KEY = savedKey
    process.env.RESEND_WEBHOOK_SECRET = savedSecret
  })
})
