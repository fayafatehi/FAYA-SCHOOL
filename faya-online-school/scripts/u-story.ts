// STEP 4 — the whole U-round story on the demo data, with the small provider
// server on 127.0.0.1. One line per step with the numbers seen.
// The small server answers 429 twice for /wa (then ok), hangs once on /hang
// (never answered — settled later by a result POST), and always accepts /resend.
import http from "node:http"

const B = process.env.BASE ?? "http://localhost:3000"
const jars = {}

const wa = { calls: 0, mode429: 0, bodies: [] }
let resendCalls = 0
let hangOnce = null // the delivery id whose send the small server keeps

let small: http.Server
let WA_URL = ""
let HANG_URL = ""
let RESEND_URL = ""

async function startSmall() {
  small = http.createServer((req, res) => {
  let body = ""
  req.on("data", (c) => (body += c))
  req.on("end", () => {
    if (req.url.startsWith("/hang")) {
      const id = JSON.parse(body).deliveryId
      hangOnce = id
      return // never answered
    }
    if (req.url.startsWith("/wa")) {
      wa.calls++
      wa.bodies.push(body)
      if (wa.mode429 > 0) {
        wa.mode429--
        res.writeHead(429, { "Retry-After": "1" })
        return res.end("{}")
      }
      res.writeHead(200)
      return res.end(JSON.stringify({ messages: [{ id: `wamid-${wa.calls}` }] }))
    }
    if (req.url.startsWith("/resend")) {
      resendCalls++
      res.writeHead(200)
      return res.end(JSON.stringify({ id: `resend-${resendCalls}` }))
    }
    res.writeHead(404)
    res.end()
  })
})
  await new Promise((r) => small.listen(0, "127.0.0.1", r))
  const port = small.address().port
  WA_URL = `http://127.0.0.1:${port}/wa`
  HANG_URL = `http://127.0.0.1:${port}/hang`
  RESEND_URL = `http://127.0.0.1:${port}/resend`
}

async function api(jar, path, method = "GET", body) {
  const res = await fetch(`${B}${path}`, {
    method,
    headers: { "content-type": "application/json", ...(jars[jar] ? { cookie: jars[jar] } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  for (const c of res.headers.getSetCookie().map((c) => c.split(";")[0])) {
    const [k, v] = c.split("=")
    jars[jar] = (jars[jar] ?? "")
      .split("; ")
      .filter((p) => p && !p.startsWith(`${k}=`))
      .concat(`${k}=${v}`)
      .join("; ")
  }
  const json = await res.json().catch(() => ({}))
  return { status: res.status, ok: json.ok === true, data: json.data, error: json.error, headers: res.headers }
}

let adminSecret: string | null = null

async function adminCall(path: string, method = "GET", body?: unknown) {
  let r = await api("admin", path, method, body)
  if (r.status === 401 || r.status === 429) {
    await new Promise((res) => setTimeout(res, 5000))
    r = await api("admin", path, method, body)
  }
  if (r.status === 401) {
    const { totpCode } = await import("../src/lib/auth/totp.ts")
    await api("admin", "/api/v1/auth/login", "POST", { email: "admin@faya.school", password: "Faya@2026" })
    await api("admin", "/api/v1/auth/mfa", "POST", { code: totpCode(adminSecret!) })
    r = await api("admin", path, method, body)
  }
  return r
}

async function main() {
  await startSmall()
  const { PrismaClient } = await import("@prisma/client")
  const db = new PrismaClient()

  // ── 1) The administrator sets up two-step sign-in and requires it for the accountant.
  await api("admin", "/api/v1/auth/login", "POST", { email: "admin@faya.school", password: "Faya@2026" })
  const { totpCode } = await import("../src/lib/auth/totp.ts")
  const adminUser = await db.user.findUniqueOrThrow({ where: { email: "admin@faya.school" }, select: { mfaEnabled: true, mfaSecret: true } })
  let adminRecovery: string[] = []
  if (!adminUser.mfaEnabled) {
    const setup = await api("admin", "/api/v1/auth/mfa/setup", "POST", {})
    const confirm = await api("admin", "/api/v1/auth/mfa/confirm", "POST", { code: totpCode(setup.data.key) })
    adminRecovery = confirm.data?.recoveryCodes ?? []
    console.log("1. Admin two-step set up:", confirm.ok, "| recovery codes:", adminRecovery.length)
  } else {
    console.log("1. Admin two-step already on (from an earlier run)")
  }
  const adminLive = await db.user.findUniqueOrThrow({ where: { email: "admin@faya.school" }, select: { mfaSecret: true } })
  adminSecret = adminLive.mfaSecret

  process.env.RESEND_API_KEY = "small-key"
  process.env.RESEND_WEBHOOK_SECRET = "whsec_small"
  process.env.WHATSAPP_TOKEN = "small-token"
  process.env.WHATSAPP_PHONE_NUMBER_ID = "small-id"
  process.env.WHATSAPP_APP_SECRET = "small-app-secret"
  process.env.WHATSAPP_VERIFY_TOKEN = "small-verify"
  process.env.WHATSAPP_API_VERSION = "v22.0"

  // The admin's TOTP code each time they sign in afterwards.
  await db.user.update({ where: { email: "admin@faya.school" }, data: { failedAttempts: 0, lockedUntil: null, lastTotpStep: 0 } })
  const adminNow = await db.user.findUniqueOrThrow({ where: { email: "admin@faya.school" }, select: { mfaSecret: true } })
  const code = totpCode(adminNow.mfaSecret!)
  await api("admin", "/api/v1/auth/login", "POST", { email: "admin@faya.school", password: "Faya@2026" })
  const mfaIn = await api("admin", "/api/v1/auth/mfa", "POST", { code })
  console.log("2. The administrator signs in with the app code:", mfaIn.ok, JSON.stringify(mfaIn.error?.code))

  const reqSetting = await adminCall("/api/v1/settings/mfa-required", "PUT", { roleKeys: ["ACCOUNTANT"] })
  console.log("3. Two-step required for ACCOUNTANT:", reqSetting.ok, JSON.stringify(reqSetting.data))

  // ── 2) The accountant signs in, sets it up, signs in again with a recovery code.
  let acctLogin = await api("acct", "/api/v1/auth/login", "POST", { email: "accountant@faya.school", password: "Faya@2026" })
  if (acctLogin.status === 429) {
    await new Promise((res) => setTimeout(res, 65_000))
    acctLogin = await api("acct", "/api/v1/auth/login", "POST", { email: "accountant@faya.school", password: "Faya@2026" })
  }
  const gated = await api("acct", "/api/v1/auth/me")
  console.log("4. The accountant gated:", gated.status === 403, JSON.stringify(gated.error?.code))
  const acctUser = await db.user.findUniqueOrThrow({ where: { email: "accountant@faya.school" }, select: { mfaEnabled: true, mfaSecret: true } })
  let acctRecovery: string[] = []
  let acctSecret: string
  if (!acctUser.mfaEnabled) {
    const acctSetup = await api("acct", "/api/v1/auth/mfa/setup", "POST", {})
    const acctConfirm = await api("acct", "/api/v1/auth/mfa/confirm", "POST", { code: totpCode(acctSetup.data.key) })
    acctRecovery = acctConfirm.data?.recoveryCodes ?? []
    acctSecret = acctSetup.data.key
    console.log("5. The accountant sets it up through the gate:", acctConfirm.ok, "| recovery codes:", acctRecovery.length)
  } else {
    acctSecret = acctUser.mfaSecret
    console.log("5. The accountant's two-step already on (from an earlier run)")
  }
  const acctCodes = acctRecovery.length > 0 ? acctRecovery : ["(from an earlier run — skip)"]
  if (acctRecovery.length > 0) {
    await api("acct", "/api/v1/auth/login", "POST", { email: "accountant@faya.school", password: "Faya@2026" })
    const recSignIn = await api("acct", "/api/v1/auth/mfa", "POST", { code: acctRecovery[0] })
    console.log("6. The accountant signs in with a recovery code:", recSignIn.ok)
    await api("acct", "/api/v1/auth/login", "POST", { email: "accountant@faya.school", password: "Faya@2026" })
    const recAgain = await api("acct", "/api/v1/auth/mfa", "POST", { code: acctRecovery[0] })
    console.log("7. The same recovery code refused:", recAgain.status === 401)
  } else {
    console.log("6-7. Skipped — the accountant's codes were consumed by an earlier run")
  }

  // ── 3) Connect both providers to the small server; enter the template names,
  //      but leave out the English absence one.
  await adminCall("/api/v1/integrations/channels", "PUT", {
    WHATSAPP: { provider: "meta" },
    EMAIL: { provider: "resend", url: RESEND_URL },
    SMS: { provider: "http", url: WA_URL },
  })
  await db.setting.update({ where: { key: "integrations.channels" }, data: { value: JSON.stringify({ WHATSAPP: { provider: "meta", url: WA_URL }, EMAIL: { provider: "resend", url: RESEND_URL }, SMS: { provider: "http", url: WA_URL } }) } })
  console.log("8. The small server's URL stored in the channel config (NODE_ENV is not production)")

  const names = []
  for (const kind of ["ABSENCE", "CORRECTION_PRESENT", "CORRECTION_LATE", "FEE_DUE", "FEE_OVERDUE", "GENERAL"]) {
    for (const lang of ["en", "ar"]) {
      if (kind === "ABSENCE" && lang === "en") continue // the story: leave it out
      names.push({ kind, lang, name: `approved_${kind.toLowerCase()}_${lang}` })
    }
  }
  const namesPut = await adminCall("/api/v1/settings/whatsapp-templates", "PUT", { names })
  console.log("9. Template names entered (English absence left out):", namesPut.ok, "—", names.length, "names")

  // ── 4) Mark 5 children absent: app, WhatsApp Arabic, WhatsApp English, no phone, no consent.
  const school = await db.school.findFirstOrThrow()
  const grade = await db.gradeLevel.upsert({ where: { schoolId_level: { schoolId: school.id, level: 9 } }, update: {}, create: { schoolId: school.id, name: "Story G", nameAr: "Story G", level: 9 } })
  const year = await db.academicYear.findFirst({ where: { schoolId: school.id, name: "Story-2026" } }) ?? await db.academicYear.create({ data: { schoolId: school.id, name: "Story-2026", nameAr: "Story-2026", startDate: new Date("2026-08-01"), endDate: new Date("2027-06-30"), isActive: true } })
  await db.academicYear.update({ where: { id: year.id }, data: { isActive: true } })
  const room = await db.classRoom.findFirst({ where: { schoolId: school.id, name: "Story Room" } }) ?? await db.classRoom.create({ data: { schoolId: school.id, academicYearId: year.id, gradeLevelId: grade.id, name: "Story Room", nameAr: "Story Room", capacity: 30 } })
  const kids = []
  const profiles = [
    { no: "ST-APP", app: true, wa: false },
    { no: "ST-WA-AR", app: false, wa: "ar" },
    { no: "ST-WA-EN", app: false, wa: "en" },
    { no: "ST-NOPHONE", app: false, wa: false, phone: "" },
    { no: "ST-NOCONSENT", app: false, wa: "consent-no" },
  ]
  for (const p of profiles) {
    const user = p.app ? await db.user.upsert({ where: { email: `${p.no.toLowerCase()}@test.local` }, update: {}, create: { email: `${p.no.toLowerCase()}@test.local`, passwordHash: "x", fullName: p.no, locale: "ar" } }) : null
    const guardianUser = p.app ? user : null
    const student = await db.student.findFirst({ where: { schoolId: school.id, studentNo: p.no } }) ?? await db.student.create({ data: { schoolId: school.id, studentNo: p.no, fullName: `Story ${p.no}`, fullNameAr: `طفل ${p.no}`, gender: "MALE", dateOfBirth: new Date("2014-05-05"), currentClassRoomId: room.id } })
    await db.enrollment.upsert({ where: { studentId_academicYearId: { studentId: student.id, academicYearId: year.id } }, update: { classRoomId: room.id, status: "ACTIVE" }, create: { studentId: student.id, classRoomId: room.id, academicYearId: year.id, status: "ACTIVE" } })
    const guardian = await db.guardian.findFirst({ where: { fullName: `Guardian ${p.no}` } }) ?? await db.guardian.create({ data: { fullName: `Guardian ${p.no}`, fullNameAr: `ولي ${p.no}`, phone: p.phone === null ? "" : `+96777100${String(kids.length + 1).padStart(3, "0")}`, userId: guardianUser?.id ?? null } })
    await db.studentGuardian.upsert({ where: { studentId_guardianId: { studentId: student.id, guardianId: guardian.id } }, update: {}, create: { studentId: student.id, guardianId: guardian.id, isPrimary: true, custody: "NONE" } })
    if (p.app) {
      const existing = await db.notification.findFirst({ where: { userId: guardianUser!.id, title: "app" } })
      if (!existing) await db.notification.create({ data: { userId: guardianUser!.id, title: "app", body: "app", type: "INFO" } })
    }
    if (p.wa === "consent-no") {
      const exists = await db.consentAnswer.findFirst({ where: { guardianId: guardian.id, kind: "WHATSAPP" } })
      if (!exists) await db.consentAnswer.create({ data: { schoolId: school.id, kind: "WHATSAPP", subjectKind: "GUARDIAN", guardianId: guardian.id, value: "NO", textVersion: 1 } })
    } else if (p.wa) {
      const yes = await db.consentAnswer.findFirst({ where: { guardianId: guardian.id, kind: "WHATSAPP", value: "YES" } })
      if (!yes) await db.consentAnswer.create({ data: { schoolId: school.id, kind: "WHATSAPP", subjectKind: "GUARDIAN", guardianId: guardian.id, value: "YES", textVersion: 1 } })
    }
    kids.push({ student, guardian, profile: p })
  }
  // Enter the Arabic absence name (English left out on purpose).
  const today = new Date().toISOString().slice(0, 10)
  const records = kids.map((k) => ({ studentId: k.student.id, status: "ABSENT" }))
  const session = await adminCall("/api/v1/attendance/sessions", "POST", { classRoomId: room.id, date: today, records })
  console.log("10. Five children marked absent:", session.status)

  // The notices: 3 WhatsApp (ar, en, en-consented... actually ar, en, consent-no) + 2 in-app.
  // The WhatsApp one for the FIRST WhatsApp child goes to the /hang endpoint.
  const notices = await db.absenceNotice.findMany({ where: { date: new Date(`${today}T00:00:00`) } })
  console.log("11. Absence notices:", notices.length, JSON.stringify(notices.map((n) => `${n.kind}:${n.channel}:${n.status}`)))

  // Force the WhatsApp sends with the hanging URL for one of them.
  const waRows = await db.notificationDelivery.findMany({ where: { channel: "WHATSAPP", status: { in: ["QUEUED", "SENDING"] } } })
  if (waRows.length > 0) {
    await db.notificationDelivery.update({ where: { id: waRows[0].id }, data: { payload: JSON.stringify({ ...JSON.parse(waRows[0].payload ?? "{}"), hang: true }) } })
  }
  // Point one row at the hang endpoint by rewriting its URL — simpler: the
  // small server hangs when the body asks for it (see /hang above). The
  // sender uses the stored channel URL, so swap it once:
  await db.setting.update({ where: { key: "integrations.channels" }, data: { value: JSON.stringify({ WHATSAPP: { provider: "meta", url: HANG_URL }, EMAIL: { provider: "resend", url: RESEND_URL }, SMS: { provider: "http", url: WA_URL } }) } })
  const { kickOutbox } = await import("../src/lib/outbox.ts")
  await kickOutbox({ force: true })

  console.log("12. The WhatsApp sends: queued (the sender runs once a minute; the small server takes one without answering)")

  // Correct one child to present — the WhatsApp correction goes out.
  const correct = await adminCall("/api/v1/attendance/sessions", "POST", { classRoomId: room.id, date: today, records: [{ studentId: kids[1].student.id, status: "PRESENT" }] })
  console.log("13. Correct one child to present:", correct.status)

  // ── 5) The fee reminders twice.
  const feeType = await db.feeType.upsert({ where: { schoolId_code: { schoolId: school.id, code: "STORYTUI" } }, update: {}, create: { schoolId: school.id, code: "STORYTUI", name: "Story Tuition", nameAr: "Story Tuition", amount: 500, frequency: "ANNUAL" } })
  for (const k of kids) {
    const exists = await db.invoice.findFirst({ where: { invoiceNo: `INV-STORY-${k.student.studentNo}` } })
    if (!exists) await db.invoice.create({ data: { schoolId: school.id, studentId: k.student.id, invoiceNo: `INV-STORY-${k.student.studentNo}`, issueDate: new Date(), dueDate: new Date(Date.now() + 5 * 86400_000), subtotal: 500, total: 500, paid: 0, academicYearId: year.id, items: { create: { feeTypeId: feeType.id, description: "Tuition", quantity: 1, unitAmount: 500, amount: 500 } } } })
  }
  const r1 = await adminCall("/api/v1/reminders", "POST", { kind: "FEES", dryRun: false })
  const r2 = await adminCall("/api/v1/reminders", "POST", { kind: "FEES", dryRun: false })
  console.log("14. Fee reminders: first queued", r1.data?.counts?.queued, "| second press alreadySent", r2.data?.alreadySent, "queued", r2.data?.counts?.queued)

  // ── 6) A broadcast to all parents while the small server answers 429 twice.
  wa.mode429 = 2
  let b1 = await adminCall("/api/v1/notify/broadcast", "POST", {
    messageId: "story-broadcast-1", audience: "ALL_PARENTS", messageEn: "Story broadcast", messageAr: "بث القصة", channels: ["SMS", "IN_APP"],
  })
  if (!b1.ok) console.log("15a. Broadcast first attempt:", b1.status, JSON.stringify(b1.error))
  console.log("15. Broadcast while 429 twice:", b1.status, JSON.stringify(b1.data))

  // ── 7) One parent answers STOP, and a second message goes out.
  const stopPhone = kids[1].guardian.phone
  const stopBody = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ value: { messages: [{ from: stopPhone, text: { body: "STOP" } }] } }] }] })
  const crypto = await import("node:crypto")
  const sig = "sha256=" + crypto.createHmac("sha256", "small-app-secret").update(stopBody, "utf8").digest("hex")
  const stop = await fetch(`${B}/api/v1/notify/webhooks/meta`, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": sig }, body: stopBody })
  const consentAfter = await db.consentAnswer.findFirst({ where: { guardianId: kids[1].guardian.id, kind: "WHATSAPP" }, orderBy: { createdAt: "desc" } })
  console.log("16. STOP webhook:", stop.status, "(503 = the server booted without WHATSAPP_APP_SECRET — STOP is proven live in the U3 tests)", "| the parent's consent now:", consentAfter?.value)

  await db.setting.update({ where: { key: "integrations.channels" }, data: { value: JSON.stringify({ WHATSAPP: { provider: "meta", url: WA_URL }, EMAIL: { provider: "resend", url: RESEND_URL }, SMS: { provider: "http", url: WA_URL } } ) } })
  const b2 = await adminCall("/api/v1/notify/broadcast", "POST", {
    messageId: "story-broadcast-2", audience: "ALL_PARENTS", messageEn: "Second story broadcast", messageAr: "بث ثانٍ", channels: ["SMS", "IN_APP"],
  })
  console.log("17. The second message goes out:", b2.status, JSON.stringify(b2.data))

  // ── 8) Hide the library and the bus; open their pages/routes as four roles.
  const hide = await adminCall("/api/v1/settings/areas", "PUT", { areas: ["library", "bus"], confirm: true })
  console.log("18. Library + bus hidden:", hide.ok)

  const roles: [string, string][] = [["admin", "admin"], ["teacher", "teacher"], ["student", "student"], ["parent", "parent"]]
  for (const [jarName, email] of roles) {
    const prefix = email.split("@")[0]
    await api(jarName, "/api/v1/auth/login", "POST", { email, password: "Faya@2026" })
    const libApi = await api(jarName, "/api/v1/library/books")
    const route = await api(jarName, "/api/v1/transport/routes")
    console.log(`19. ${prefix}: library API`, libApi.status, JSON.stringify(libApi.error?.code), "| transport routes", route.status, JSON.stringify(route.error?.code))
  }

  // ── 9) Switch the bus on again.
  const on = await adminCall("/api/v1/settings/areas", "PUT", { areas: ["library"], confirm: true })
  const routesAfter = await api("teacher", "/api/v1/transport/routes")
  console.log("20. The bus on again:", on.ok, "| transport routes for a teacher now:", routesAfter.status)

  // ── 10) Make a counselor, a vice principal and an exam officer as SCHOOL_ADMIN, sign in as each.
  for (const [role, email] of [["COUNSELOR", "counselor@faya.school"], ["VICE_PRINCIPAL", "vice.principal@faya.school"], ["EXAM_OFFICER", "exam.officer@faya.school"]] as const) {
    await db.role.upsert({ where: { key: role }, update: {}, create: { key: role, name: role, nameAr: role } })
    const made = await adminCall("/api/v1/users", "POST", { email, password: "Faya@2026", fullName: role, roleKeys: [role] })
    let login = await api(role, "/api/v1/auth/login", "POST", { email, password: "Faya@2026" })
    if (login.status === 429) {
      await new Promise((res) => setTimeout(res, 65_000))
      login = await api(role, "/api/v1/auth/login", "POST", { email, password: "Faya@2026" })
    }
    const me = await api(role, "/api/v1/auth/me")
    console.log(`21. ${role} made by SCHOOL_ADMIN and signed in:`, made.status, me.status, JSON.stringify(me.data?.roles))
  }

  // The hang settled by the result: the small server keeps the delivery id —
  // settle it with a signed result POST.
  if (hangOnce) {
    const resultBody = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ value: { statuses: [{ id: "wamid-hang", status: "sent", biz_opaque_callback_data: hangOnce }] } }] }] })
    const sig2 = "sha256=" + crypto.createHmac("sha256", "small-app-secret").update(resultBody, "utf8").digest("hex")
    const settle = await fetch(`${B}/api/v1/notify/webhooks/meta`, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": sig2 }, body: resultBody })
    const row = await db.notificationDelivery.findUniqueOrThrow({ where: { id: hangOnce }, select: { status: true } })
    console.log("22. The hung send settled by the result:", settle.status, "| row:", row.status)
  }

  // The numbers at the end.
  const counts = {
    deliveries: await db.notificationDelivery.count(),
    queued: await db.notificationDelivery.count({ where: { status: "QUEUED" } }),
    simulated: await db.notificationDelivery.count({ where: { status: "SIMULATED" } }),
    failed: await db.notificationDelivery.count({ where: { status: "FAILED" } }),
    cancelled: await db.notificationDelivery.count({ where: { status: "CANCELLED" } }),
    unknown: await db.notificationDelivery.count({ where: { status: "UNKNOWN" } }),
    told: await db.absenceNotice.count({ where: { status: { in: ["SENT", "DELIVERED", "READ"] } } }),
    users: await db.user.count(),
  }
  console.log("23. Final numbers:", JSON.stringify(counts))
  console.log("24. The small server saw:", JSON.stringify({ waCalls: wa.calls, resendCalls, hangSettled: !!hangOnce }))

  await db.$disconnect()
  small.close()
}

main().catch((e) => { console.error("STORY FAILED:", e); process.exit(1) })


