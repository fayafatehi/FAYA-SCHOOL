// U2 live walk-through against the running demo server: broadcast queued and
// answered at once, the sender delivers, dedupe on the second press, the
// history masked. Uses the console provider (nothing leaves the machine).
import { totpCode } from "../src/lib/auth/totp"

const B = process.env.BASE ?? "http://localhost:3000"
let cookie = ""
async function api(path: string, method = "GET", body?: unknown) {
  const res = await fetch(`${B}${path}`, {
    method,
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  for (const c of res.headers.getSetCookie().map((c) => c.split(";")[0])) {
    const [k, v] = c.split("=")
    cookie = cookie ? cookie.split("; ").filter((p) => !p.startsWith(`${k}=`)).concat(`${k}=${v}`).join("; ") : `${k}=${v}`
  }
  return { status: res.status, json: await res.json().catch(() => ({})) }
}

async function main() {
  const login = await api("/api/v1/auth/login", "POST", { email: "admin@faya.school", password: "Faya@2026" })
  if ((login.json as { data?: { mfaRequired?: boolean } }).data?.mfaRequired) {
    const { PrismaClient } = await import("@prisma/client")
    const db = new PrismaClient()
    const u = await db.user.findUniqueOrThrow({ where: { email: "admin@faya.school" }, select: { mfaSecret: true } })
    await api("/api/v1/auth/mfa", "POST", { code: totpCode(u.mfaSecret!) })
    await db.$disconnect()
    console.log("0. The administrator passed the two-step code")
  } else {
    console.log("0. The administrator signed in:", login.status)
  }

  // 1) A broadcast: answered at once with QUEUED rows.
  const b1 = await api("/api/v1/notify/broadcast", "POST", {
    messageId: "u2-live-broadcast-1", audience: "ALL_PARENTS", messageEn: "U2 live: school opens at 8.", messageAr: "بث مباشر: تبدأ المدرسة الساعة 8.", channels: ["SMS", "IN_APP"], emergency: false,
  })
  console.log("1. Broadcast queued:", b1.status, JSON.stringify((b1.json as { data?: Record<string, number> }).data))

  // 2) The second press with the SAME message id: nothing new.
  const b2 = await api("/api/v1/notify/broadcast", "POST", {
    messageId: "u2-live-broadcast-1", audience: "ALL_PARENTS", messageEn: "U2 live: school opens at 8.", messageAr: "بث مباشر: تبدأ المدرسة الساعة 8.", channels: ["SMS", "IN_APP"], emergency: false,
  })
  console.log("2. The same message again:", b2.status, JSON.stringify((b2.json as { data?: Record<string, number> }).data))

  // 3) The sender: wait two seconds, then the history shows the results.
  await new Promise((r) => setTimeout(r, 3000))
  const h1 = await api("/api/v1/notify/history?pageSize=5")
  const sum = (h1.json as { data?: { summary?: Record<string, number> } }).data?.summary ?? {}
  console.log("3. The history counts after the sender ran:", JSON.stringify(sum))

  // 4) Reminders twice: the second press answers how many went out.
  const r1 = await api("/api/v1/reminders", "POST", { kind: "FEES", dryRun: false })
  const r1d = (r1.json as { data?: { counts?: { queued?: number } } }).data
  console.log("4. Fee reminders queued:", r1.status, r1d?.counts?.queued)
  const r2 = await api("/api/v1/reminders", "POST", { kind: "FEES", dryRun: false })
  const r2d = (r2.json as { data?: { alreadySent?: number; counts?: { queued?: number } } }).data
  console.log("5. The same reminders again: alreadySent", r2d?.alreadySent, "queued", r2d?.counts?.queued)

  // 6) A test send: queued, then the phone masked in the history.
  await api("/api/v1/integrations/test-send", "POST", { channel: "SMS", recipient: "0771000119" })
  await new Promise((r) => setTimeout(r, 2500))
  const h2 = await api("/api/v1/notify/history?channel=SMS&pageSize=3")
  const items = (h2.json as { data?: { items?: { recipientMasked: string | null; status: string }[] } }).data?.items ?? []
  console.log("6. The newest SMS rows:", JSON.stringify(items.map((i) => ({ to: i.recipientMasked, st: i.status }))))
  const raw = JSON.stringify(h2.json)
  console.log("7. No full phone number in the history answer:", !raw.includes("771000119") && !raw.includes("77123459"))
}

main().catch((e) => { console.error("U2 WALKTHROUGH FAILED:", e); process.exit(1) })
