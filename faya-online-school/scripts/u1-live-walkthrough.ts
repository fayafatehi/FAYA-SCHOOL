// U1 live walk-through against the running demo server (npm run start), on a
// freshly seeded database. Self-contained: the administrator changes their own
// password, sets two-step up, requires it for the accountant, and the whole
// gate + reset + permission story runs from there. Prints one line per step.
import { totpCode } from "../src/lib/auth/totp"

const B = process.env.BASE ?? "http://localhost:3000"
const jars: Record<string, string> = {}

async function api(jar: string, path: string, method = "GET", body?: unknown) {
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
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; data?: never; error?: { code: string } }
  return { status: res.status, ok: json.ok === true, data: json.data, error: json.error }
}

async function main() {
  const { PrismaClient } = await import("@prisma/client")
  const db = new PrismaClient()

  // 1) The administrator signs in and changes the own password.
  await api("admin", "/api/v1/auth/login", "POST", { email: "admin@faya.school", password: "Faya@2026" })
  const pw = await api("admin", "/api/v1/auth/password", "POST", { currentPassword: "Faya@2026", newPassword: "Faya@2027x" })
  console.log("1. The administrator changes the own password:", pw.ok)

  // 2) The set-up: QR from the server, the key as text, the code switches it on.
  const setup = await api("admin", "/api/v1/auth/mfa/setup", "POST", {})
  const { key, qrDataUrl, otpauthUrl } = setup.data as unknown as { key: string; qrDataUrl: string; otpauthUrl: string }
  console.log("2. The set-up: QR on the server:", qrDataUrl.startsWith("data:image/png"), "| issuer:", decodeURIComponent((otpauthUrl.match(/issuer=([^&]+)/) ?? ["", ""])[1]), "| key kept as text:", key.length > 20)
  const confirm = await api("admin", "/api/v1/auth/mfa/confirm", "POST", { code: totpCode(key) })
  const codes = (confirm.data as unknown as { recoveryCodes: string[] } | undefined)?.recoveryCodes ?? []
  console.log("3. The first code switches it on:", confirm.ok, "| ten recovery codes shown once:", codes.length === 10, "| format:", codes[0]?.replace(/-/g, "").length === 20)

  // 4) Sign in again: the code step; a wrong code refused; the app code in.
  const relog = await api("admin", "/api/v1/auth/login", "POST", { email: "admin@faya.school", password: "Faya@2027x" })
  const relogMfa = (relog.data as { mfaRequired?: boolean } | undefined)?.mfaRequired
  const bad = await api("admin", "/api/v1/auth/mfa", "POST", { code: "000000" })
  const adminRow = await db.user.findUniqueOrThrow({ where: { email: "admin@faya.school" }, select: { mfaSecret: true } })
  const good = await api("admin", "/api/v1/auth/mfa", "POST", { code: totpCode(adminRow.mfaSecret!) })
  console.log("4. Sign-in asks for the code:", relogMfa === true, "| a wrong one refused:", bad.status === 401, "| the right one signs in:", good.ok)

  // 5) A recovery code signs in once, twice refused.
  await api("admin", "/api/v1/auth/login", "POST", { email: "admin@faya.school", password: "Faya@2027x" })
  const rec1 = await api("admin", "/api/v1/auth/mfa", "POST", { code: codes[0] })
  await api("admin", "/api/v1/auth/login", "POST", { email: "admin@faya.school", password: "Faya@2027x" })
  const rec2 = await api("admin", "/api/v1/auth/mfa", "POST", { code: codes[0] })
  console.log("5. A recovery code signs in once:", rec1.ok, "| twice refused:", rec2.status === 401)

  // 6) The school requires two-step for ACCOUNTANT (the changer has it).
  const req = await api("admin", "/api/v1/settings/mfa-required", "PUT", { roleKeys: ["ACCOUNTANT"] })
  console.log("6. Two-step required for ACCOUNTANT:", req.ok)

  // 7) The accountant: signs in, the gate closes the APIs, the set-up stays open.
  await api("acct", "/api/v1/auth/login", "POST", { email: "accountant@faya.school", password: "Faya@2026" })
  const gatedMe = await api("acct", "/api/v1/auth/me")
  const gatedList = await api("acct", "/api/v1/students?pageSize=1")
  const gatedSetup = await api("acct", "/api/v1/auth/mfa/setup", "POST", {})
  console.log("7. The accountant is gated:", gatedMe.status === 403, JSON.stringify(gatedMe.error?.code), "| data route:", gatedList.status, "| the set-up stays open:", gatedSetup.ok)

  // 8) The accountant sets it up through the gate; the APIs work again.
  const acctKey = (gatedSetup.data as unknown as { key: string }).key
  const acctConfirm = await api("acct", "/api/v1/auth/mfa/confirm", "POST", { code: totpCode(acctKey) })
  const acctMe = await api("acct", "/api/v1/auth/me")
  console.log("8. Set up through the gate:", acctConfirm.ok, "| APIs work again:", acctMe.ok)

  // 9) Required means it cannot be switched off.
  const acctRow = await db.user.findUniqueOrThrow({ where: { email: "accountant@faya.school" }, select: { mfaSecret: true } })
  const off = await api("acct", "/api/v1/auth/mfa/disable", "POST", { password: "Faya@2026", code: totpCode(acctRow.mfaSecret!) })
  console.log("9. Switching off refused:", off.status === 409, JSON.stringify(off.error?.code))

  // 10) The administrator resets the accountant's two-step (lost phone).
  const acctId = (acctMe.data as unknown as { id: string }).id
  const reset = await api("admin", `/api/v1/users/${acctId}/mfa-reset`, "POST", { reason: "Lost phone, no recovery code" })
  const acctAfter = await db.user.findUniqueOrThrow({ where: { id: acctId } })
  const notif = await db.notification.count({ where: { userId: acctId, title: { contains: "reset" } } })
  const audit = await db.auditLog.findFirst({ where: { action: "MFA_RESET", entityId: acctId }, orderBy: { createdAt: "desc" } })
  console.log("10. The reset works:", reset.ok, "| two-step off:", !acctAfter.mfaEnabled, "| session version up:", acctAfter.sessionVersion > 1, "| notification:", notif >= 1, "| audit with reason, no code:", (audit?.meta ?? "").includes("Lost phone") && !(audit?.meta ?? "").includes("secret"))

  // 11) The accountant signs in again (no code now), signs out everywhere.
  await api("acct2", "/api/v1/auth/login", "POST", { email: "accountant@faya.school", password: "Faya@2026" })
  const everywhere = await api("acct2", "/api/v1/auth/sessions", "POST", {})
  const ver = await db.user.findUniqueOrThrow({ where: { id: acctId }, select: { sessionVersion: true } })
  console.log("11. Sign out everywhere:", everywhere.ok, "| version up:", ver.sessionVersion > acctAfter.sessionVersion)

  // 12) The IT_SUPPORT rule.
  await api("it", "/api/v1/auth/login", "POST", { email: "itsupport@faya.school", password: "Faya@2026" })
  const users = await api("it", "/api/v1/users?pageSize=50")
  const items = (users.data as unknown as { items: { id: string; roles: { key: string }[] }[] }).items
  const byRole = (k: string) => items.find((u) => u.roles.some((r) => r.key === k))!
  const saPw = await api("it", `/api/v1/users/${byRole("SCHOOL_ADMIN").id}`, "PUT", { password: "TryPass1234x" })
  const tPw = await api("it", `/api/v1/users/${byRole("TEACHER").id}`, "PUT", { password: "TeachPass99x" })
  const saReset = await api("it", `/api/v1/users/${byRole("SCHOOL_ADMIN").id}/mfa-reset`, "POST", { reason: "Live refusal" })
  console.log("12. IT_SUPPORT vs SCHOOL_ADMIN password:", saPw.status === 403, "| vs TEACHER:", tPw.ok, "| vs SCHOOL_ADMIN two-step reset:", saReset.status === 403)

  // 13) Who may change the requirement: only somebody WITH two-step.
  await api("it2", "/api/v1/auth/login", "POST", { email: "itsupport@faya.school", password: "Faya@2026" })
  const byIt = await api("it2", "/api/v1/settings/mfa-required", "PUT", { roleKeys: [] })
  console.log("13. Without two-step yourself, the requirement cannot be changed:", byIt.status === 403, JSON.stringify(byIt.error?.code))

  await db.$disconnect()
}

main().catch((e) => {
  console.error("WALKTHROUGH FAILED:", e)
  process.exit(1)
})
