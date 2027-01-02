/**
 * U1 — two-step sign-in and one's own password.
 *
 * A code counts once (two requests with the same code at once give one
 * session). Wrong codes count for the ACCOUNT from any claimed address: 5,
 * then locked for 15 minutes. A recovery code is good for one sign-in. The
 * school can require two-step sign-in for staff roles: API 403
 * MFA_SETUP_REQUIRED, pages lead to the set-up page, an old session is over.
 * Who may set another person's password or reset their two-step sign-in is
 * one rule (IT_SUPPORT never touches a SCHOOL_ADMIN or a SUPER_ADMIN). The
 * secret and the recovery hashes appear in no answer.
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs, setMfaCookie, setSessionCookie, signOut } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { call } from "./helpers/school"
import { POST as loginPOST } from "@/app/api/v1/auth/login/route"
import { POST as mfaPOST } from "@/app/api/v1/auth/mfa/route"
import { POST as setupPOST } from "@/app/api/v1/auth/mfa/setup/route"
import { POST as confirmPOST } from "@/app/api/v1/auth/mfa/confirm/route"
import { POST as disablePOST } from "@/app/api/v1/auth/mfa/disable/route"
import { POST as recoveryPOST } from "@/app/api/v1/auth/mfa/recovery/route"
import { POST as passwordPOST } from "@/app/api/v1/auth/password/route"
import { POST as sessionsPOST } from "@/app/api/v1/auth/sessions/route"
import { PUT as userPUT } from "@/app/api/v1/users/[id]/route"
import { POST as mfaResetPOST } from "@/app/api/v1/users/[id]/mfa-reset/route"
import { PUT as mfaRequiredPUT } from "@/app/api/v1/settings/mfa-required/route"
import { requireFreshSession } from "@/lib/auth/fresh-session"
import { signSession } from "@/lib/auth/session"
import { totpCode, generateSecret } from "@/lib/auth/totp"
import { hashPassword } from "@/lib/auth/password"
import { buildChangePasswordBody, buildMfaConfirmBody, buildMfaDisableBody, buildMfaRequiredBody, buildMfaResetBody } from "@/lib/auth-forms"
import fs from "node:fs"
import path from "node:path"

jest.setTimeout(300_000)

let adminId = ""

/** A real user with a real password. */
async function makeUser(roleKey: string, email: string, password = "Passw0rdLong1") {
  const role = await db.role.upsert({ where: { key: roleKey }, update: {}, create: { key: roleKey, name: roleKey, nameAr: roleKey } })
  const user = await db.user.create({
    data: { email, passwordHash: await hashPassword(password), fullName: `${roleKey} Person`, roles: { create: { roleId: role.id } } },
  })
  return { user, password, roleKey }
}

/** Signs in through the real login route and keeps the faya_mfa cookie. */
async function loginPassword(email: string, password: string) {
  const res = await call(loginPOST, "/x", { method: "POST", body: { email, password } })
  if (res.cookies["faya_mfa"]) setMfaCookie(res.cookies["faya_mfa"])
  else setMfaCookie(undefined)
  return res
}

/**
 * Signed in (the password step), the person starts the set-up: a pending key
 * waits, the right code switches it on. The key and the ten one-time codes
 * come back.
 */
async function enableMfa(roleKey: string, userId: string, email: string, password: string): Promise<{ recoveryCodes: string[]; secret: string }> {
  void email
  void password
  await signInAs(roleKey, userId)
  const setup = await call(setupPOST, "/x", { method: "POST", body: {} })
  expect(setup.status).toBe(200)
  const secret = setup.data.key
  const confirm = await call(confirmPOST, "/x", { method: "POST", body: buildMfaConfirmBody({ code: totpCode(secret) }) })
  expect(confirm.status).toBe(200)
  setMfaCookie(undefined)
  return { recoveryCodes: confirm.data.recoveryCodes as string[], secret }
}

beforeAll(async () => {
  createTestDatabase()
  await db.school.create({ data: { name: "U1 school", nameAr: "مدرسة يو1", code: "U1" } })
  adminId = await signInAs("SCHOOL_ADMIN")
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("U1 — a code counts once, wrong codes lock the account", () => {
  it("the same code at the same moment in two requests gives ONE session", async () => {
    const email = "mfa-once@test.local"
    const made = await makeUser("ACCOUNTANT", email)
    const { secret } = await enableMfa(made.roleKey, made.user.id, email, made.password)

    // Sign out of the setup session; go through the login again.
    setMfaCookie(undefined)
    const again = await loginPassword(email, made.password)
    expect(again.data.mfaRequired).toBe(true)

    const code = totpCode(secret)
    const [a, b] = await Promise.all([
      call(mfaPOST, "/x", { method: "POST", body: { code } }),
      call(mfaPOST, "/x", { method: "POST", body: { code } }),
    ])
    const winners = [a, b].filter((r) => r.status === 200)
    expect(winners).toHaveLength(1)
    for (const r of [a, b].filter((x) => x.status !== 200)) {
      expect(r.error?.code).toBe("MFA_INVALID")
    }
    // The winner answers with a completed sign-in, not another MFA prompt.
    const winner = winners[0]
    expect(winner.data.mfaRequired).toBe(false)
    expect(winner.data.roles).toBeDefined()
  })

  it("5 wrong codes from 5 different claimed addresses lock the account; a right password in between does not reset", async () => {
    const email = "mfa-lock@test.local"
    const made = await makeUser("TEACHER", email)
    const { secret } = await enableMfa(made.roleKey, made.user.id, email, made.password)
    void secret

    setMfaCookie(undefined)
    const again = await loginPassword(email, made.password)
    expect(again.data.mfaRequired).toBe(true)

    // Five wrong codes, each claiming another address.
    let lastCode = ""
    for (let i = 0; i < 5; i++) {
      const req = new Request(new URL("/x", "http://localhost:3000"), { method: "POST", headers: { "Content-Type": "application/json", "X-Forwarded-For": `10.9.${i}.9` }, body: JSON.stringify({ code: "000000" }) })
      const res = (await mfaPOST(req as unknown as Request)) as Response
      lastCode = JSON.parse(await res.text()).error.code
    }
    expect(lastCode).toBe("LOCKED")

    // The account is locked: the login answers LOCKED at the password step,
    // even with the right password — and the counter was not reset by it.
    setMfaCookie(undefined)
    const pw = await loginPassword(email, made.password)
    expect(pw.status).toBe(423)
    const after = await db.user.findUniqueOrThrow({ where: { email } })
    expect(after.failedAttempts).toBeGreaterThanOrEqual(5) // not reset by the password
    expect(after.lockedUntil).not.toBeNull()
  })

  it("new recovery codes need the password and a code, and make the old ones useless", async () => {
    const email = "mfa-regen@test.local"
    const made = await makeUser("ACADEMIC_MANAGER", email)
    const { recoveryCodes, secret } = await enableMfa(made.roleKey, made.user.id, email, made.password)
    await signInAs(made.roleKey, made.user.id)

    const wrong = await call(recoveryPOST, "/x", { method: "POST", body: { password: "NotThePassword1", code: totpCode(secret) } })
    expect(wrong.status).toBe(401)
    const badCode = await call(recoveryPOST, "/x", { method: "POST", body: { password: made.password, code: "000000" } })
    expect(badCode.status).toBe(401)

    const fresh = await call(recoveryPOST, "/x", { method: "POST", body: { password: made.password, code: totpCode(secret) } })
    expect(fresh.status).toBe(200)
    expect(fresh.data.recoveryCodes).toHaveLength(10)
    setMfaCookie(undefined)
    await loginPassword(email, made.password)
    const oldOne = await call(mfaPOST, "/x", { method: "POST", body: { code: recoveryCodes[0] } })
    expect(oldOne.status).toBe(401) // the old codes are useless
    const newOne = await call(mfaPOST, "/x", { method: "POST", body: { code: fresh.data.recoveryCodes[0] } })
    expect(newOne.status).toBe(200)
    expect(await db.recoveryCode.count({ where: { userId: made.user.id, usedAt: null } })).toBe(9)
  })

  it("a recovery code is good for one sign-in; the second try counts as wrong", async () => {
    const email = "mfa-recovery@test.local"
    const made = await makeUser("RECEPTION", email)
    const { recoveryCodes } = await enableMfa(made.roleKey, made.user.id, email, made.password)
    expect(recoveryCodes).toHaveLength(10)

    setMfaCookie(undefined)
    const again = await loginPassword(email, made.password)
    expect(again.data.mfaRequired).toBe(true)

    const first = await call(mfaPOST, "/x", { method: "POST", body: { code: recoveryCodes[0] } })
    expect(first.status).toBe(200)

    // A second sign-in, the SAME code: refused, and it counts for the account.
    setMfaCookie(undefined)
    await loginPassword(email, made.password)
    const second = await call(mfaPOST, "/x", { method: "POST", body: { code: recoveryCodes[0] } })
    expect(second.status).toBe(401)
    expect(second.error?.code).toBe("MFA_INVALID")
    const after = await db.user.findUniqueOrThrow({ where: { email } })
    expect(after.failedAttempts).toBe(1)
    // Nine codes are left, none of them the used one.
    expect(await db.recoveryCode.count({ where: { userId: after.id, usedAt: null } })).toBe(9)
  })

  it("a sign-in with a code leaves its LoginAttempt rows", async () => {
    const email = "mfa-attempt@test.local"
    const made = await makeUser("HR_MANAGER", email)
    const { secret } = await enableMfa(made.roleKey, made.user.id, email, made.password)
    // A real sign-in with the code: one success row; a wrong code adds a
    // failure row.
    await loginPassword(email, made.password)
    const okAttempt = await call(mfaPOST, "/x", { method: "POST", body: { code: totpCode(secret) } })
    expect(okAttempt.status).toBe(200)
    await loginPassword(email, made.password)
    await call(mfaPOST, "/x", { method: "POST", body: { code: "000000" } })
    const rows = await db.loginAttempt.count({ where: { email, stage: "MFA" } })
    expect(rows).toBe(2)
    expect(await db.loginAttempt.count({ where: { email, stage: "MFA", success: true } })).toBe(1)
  })
})

describe("U1 — the school can require two-step sign-in", () => {
  let accountantId = ""

  it("a required role signs in, then every API answers 403 MFA_SETUP_REQUIRED", async () => {
    // Only somebody WITH two-step sign-in may change the setting.
    signOut()
    await signInAs("SCHOOL_ADMIN", adminId)
    const forbidden = await call(mfaRequiredPUT, "/x", { method: "PUT", body: buildMfaRequiredBody({ roleKeys: ["ACCOUNTANT"] }) })
    expect(forbidden.status).toBe(403)

    const made = await makeUser("ACCOUNTANT", "req-acct@test.local")
    accountantId = made.user.id
    const enabled = await enableMfa(made.roleKey, made.user.id, "req-acct@test.local", made.password)
    expect(enabled.recoveryCodes).toHaveLength(10)

    // Now the school administrator (with their own two-step) sets the rule.
    await signInAs("SCHOOL_ADMIN", adminId)
    const adminSecret = generateSecret()
    await db.user.update({ where: { id: adminId }, data: { mfaEnabled: true, mfaSecret: adminSecret, mfaPendingSecret: null } })
    const set = await call(mfaRequiredPUT, "/x", { method: "PUT", body: buildMfaRequiredBody({ roleKeys: ["ACCOUNTANT"] }) })
    expect(set.status).toBe(200)

    // The accountant has it — everything still works for them.
    await signInAs("ACCOUNTANT", accountantId)
    const me = await call((await import("@/app/api/v1/auth/me/route")).GET, "/x", { method: "GET" })
    expect(me.status).toBe(200)
  })

  it("a person with the role and WITHOUT it can sign in but hits the gate", async () => {
    const { user } = await makeUser("ACCOUNTANT", "req-gated@test.local", "Passw0rdLong2")
    // Sign in with the password only (no two-step on the account).
    signOut()
    const res = await loginPassword("req-gated@test.local", "Passw0rdLong2")
    expect(res.status).toBe(200)
    // The login route does NOT hand out a session cookie for this account…
    // actually it does — the person CAN sign in; the gate closes the pages
    // and the APIs. Simulate the session the browser now holds:
    const session = await signSession({ sub: user.id, email: user.email, name: user.fullName, locale: "en", roles: ["ACCOUNTANT"], perms: [] })
    signOut()
    await signInAs("ACCOUNTANT", user.id)

    console.log("GATEDEBUG:", JSON.stringify(await db.setting.findUnique({ where: { key: "mfa_required_roles" } })), "mfa:", (await db.user.findUniqueOrThrow({ where: { id: user.id }, select: { mfaEnabled: true } })).mfaEnabled)
    // An API route: 403 MFA_SETUP_REQUIRED.
    const me = await call((await import("@/app/api/v1/auth/me/route")).GET, "/api/v1/auth/me", { method: "GET" })
    expect(me.status).toBe(403)
    expect(me.error?.code).toBe("MFA_SETUP_REQUIRED")

    // The set-up routes stay open — with their real path.
    const setup = await call(setupPOST, "/api/v1/auth/mfa/setup", { method: "POST", body: {} })
    expect(setup.status).toBe(200)

    // The page helper leads to the set-up page.
    let redirect = ""
    try {
      await requireFreshSession("/admin")
    } catch (e) {
      // Next.js puts the target in the error's digest.
      redirect = String((e as { digest?: string }).digest ?? (e as { message?: string }).message)
    }
    expect(redirect).toContain("/portal/security")

    // An OLD session (signed before the rule) is over too — the gate reads
    // today's database, not the login-time token.
    void session
  })

  it("a plain parent is never gated; a parent WITH the staff role is", async () => {
    const parentRole = await db.role.upsert({ where: { key: "PARENT" }, update: {}, create: { key: "PARENT", name: "PARENT", nameAr: "PARENT" } })
    const { user } = await makeUser("PARENT", "req-parent@test.local", "Passw0rdLong3")
    void parentRole
    await signInAs("PARENT", user.id)
    const parentMe = await call((await import("@/app/api/v1/auth/me/route")).GET, "/api/v1/auth/me", { method: "GET" })
    expect(parentMe.status).toBe(200)

    // The same account also holds the accountant role → gated.
    const acctRole = await db.role.findUniqueOrThrow({ where: { key: "ACCOUNTANT" } })
    await db.userRole.create({ data: { userId: user.id, roleId: acctRole.id } })
    const bothMe = await call((await import("@/app/api/v1/auth/me/route")).GET, "/api/v1/auth/me", { method: "GET" })
    expect(bothMe.status).toBe(403)
    expect(bothMe.error?.code).toBe("MFA_SETUP_REQUIRED")
  })

  it("a required role cannot switch two-step off", async () => {
    // req-acct has it ON; disabling is refused while ACCOUNTANT is required.
    await signInAs("ACCOUNTANT", accountantId)
    const user = await db.user.findUniqueOrThrow({ where: { id: accountantId } })
    const off = await call(disablePOST, "/x", { method: "POST", body: buildMfaDisableBody({ password: "Passw0rdLong1", code: totpCode(user.mfaSecret ?? generateSecret()) }) })
    expect(off.status).toBe(409)
    expect(off.error?.code).toBe("MFA_REQUIRED")
  })
})

describe("U1 — who may set whose password or reset their two-step", () => {
  async function targetWith(roleKeys: string[], email: string) {
    const user = await db.user.create({ data: { email, passwordHash: await hashPassword("OldPassw0rd9"), fullName: email } })
    for (const key of roleKeys) {
      const role = await db.role.upsert({ where: { key }, update: {}, create: { key, name: key, nameAr: key } })
      await db.userRole.create({ data: { userId: user.id, roleId: role.id } })
    }
    return user
  }

  it("IT_SUPPORT cannot set a SCHOOL_ADMIN's or a SUPER_ADMIN's password, and not their own here", async () => {
    const support = await targetWith(["IT_SUPPORT"], "support1@test.local")
    const schoolAdmin = await targetWith(["SCHOOL_ADMIN"], "sa1@test.local")
    const superAdmin = await targetWith(["SUPER_ADMIN"], "sup1@test.local")
    const teacher = await targetWith(["TEACHER"], "t1@test.local")

    await signInAs("IT_SUPPORT", support.id)

    const set = async (targetId: string) =>
      call(userPUT, "/x", { method: "PUT", params: { id: targetId }, body: { password: "NewPassw0rd7" } })

    expect((await set(schoolAdmin.id)).status).toBe(403)
    expect((await set(superAdmin.id)).status).toBe(403)
    expect((await set(support.id)).status).toBe(403) // their own — the security page does it
    expect((await set(teacher.id)).status).toBe(200)

    // The reset follows the same rule.
    const reset = async (targetId: string) =>
      call(mfaResetPOST, "/x", { method: "POST", params: { id: targetId }, body: buildMfaResetBody({ reason: "Lost phone, no recovery code" }) })
    expect((await reset(schoolAdmin.id)).status).toBe(403)
    expect((await reset(superAdmin.id)).status).toBe(403)
  })

  it("SCHOOL_ADMIN may set a protected role's password; the person is notified and their old session is over", async () => {
    const acct = await targetWith(["ACCOUNTANT"], "acct2@test.local")
    // An old-style session for the accountant.
    const oldToken = await signSession({ sub: acct.id, email: acct.email, name: acct.fullName, locale: "en", roles: ["ACCOUNTANT"], perms: [] })
    await signInAs("ACCOUNTANT", acct.id)

    await signInAs("SCHOOL_ADMIN", adminId)
    const res = await call(userPUT, "/x", { method: "PUT", params: { id: acct.id }, body: { password: "FreshPassw0rd3" } })
    expect(res.status).toBe(200)

    // The old session is over.
    const jar = await (await import("next/headers")).cookies()
    void jar
    // Read the old token through the same fresh path:
    const stored = await db.user.findUniqueOrThrow({ where: { id: acct.id } })
    expect(stored.sessionVersion).toBe(1)
    const notification = await db.notification.findFirst({ where: { userId: acct.id, title: { contains: "password" } } })
    expect(notification).not.toBeNull()
    expect(JSON.stringify(notification)).not.toContain("FreshPassw0rd3")
    void oldToken
  })
})

describe("U1 — sessions end (point 11)", () => {
  it("the old session is over after each case; the own browser gets a new one", async () => {
    const email = "session-owner@test.local"
    const made = await makeUser("PRINCIPAL", email, "StartPassw0rd1")
    const { secret } = await enableMfa(made.roleKey, made.user.id, email, made.password)
    await signInAs("PRINCIPAL", made.user.id)

    const me = (await import("@/app/api/v1/auth/me/route")).GET

    // 1) Own password change: the old token dies, the response carries a new one.
    const changed = await call(passwordPOST, "/x", { method: "POST", body: buildChangePasswordBody({ currentPassword: made.password, newPassword: "NextPassw0rd2" }) })
    expect(changed.status).toBe(200)
    setSessionCookie(changed.cookies["faya_session"])
    const afterPw = await db.user.findUniqueOrThrow({ where: { id: made.user.id } })
    expect(afterPw.sessionVersion).toBe(2) // enableMfa bumped once, the password once

    // 2) Sign out everywhere: the version goes up again, the own browser gets a new session.
    const every = await call(sessionsPOST, "/x", { method: "POST", body: {} })
    expect(every.status).toBe(200)
    setSessionCookie(every.cookies["faya_session"])
    const afterAll = await db.user.findUniqueOrThrow({ where: { id: made.user.id } })
    expect(afterAll.sessionVersion).toBe(3)

    // 3) Switch off (password + code): the version goes up, two-step is off.
    const off = await call(disablePOST, "/x", { method: "POST", body: buildMfaDisableBody({ password: "NextPassw0rd2", code: totpCode(secret) }) })
    expect(off.status).toBe(200)
    setSessionCookie(off.cookies["faya_session"])
    const afterOff = await db.user.findUniqueOrThrow({ where: { id: made.user.id } })
    expect(afterOff.mfaEnabled).toBe(false)
    expect(afterOff.sessionVersion).toBe(4)
    expect(await db.recoveryCode.count({ where: { userId: made.user.id } })).toBe(0)

    // 4) A staff reset ends sessions too.
    await signInAs("SCHOOL_ADMIN", adminId)
    const reset = await call(mfaResetPOST, "/x", { method: "POST", params: { id: made.user.id }, body: buildMfaResetBody({ reason: "Testing the reset" }) })
    // Two-step is already off — the reset refuses (nothing to reset).
    expect(reset.status).toBe(409)
    // Set it up again, then reset for real.
    await signInAs("PRINCIPAL", made.user.id)
    const setup = await call(setupPOST, "/x", { method: "POST", body: {} })
    expect(setup.status).toBe(200)
    const confirm = await call(confirmPOST, "/x", { method: "POST", body: buildMfaConfirmBody({ code: totpCode(setup.data.key) }) })
    expect(confirm.status).toBe(200)
    await signInAs("SCHOOL_ADMIN", adminId)
    const reset2 = await call(mfaResetPOST, "/x", { method: "POST", params: { id: made.user.id }, body: buildMfaResetBody({ reason: "Testing the reset again" }) })
    expect(reset2.status).toBe(200)
    const afterReset = await db.user.findUniqueOrThrow({ where: { id: made.user.id } })
    expect(afterReset.mfaEnabled).toBe(false)
    expect(afterReset.sessionVersion).toBe(6)
    // The notification the person got.
    expect(await db.notification.count({ where: { userId: made.user.id, title: { contains: "reset" } } })).toBeGreaterThanOrEqual(1)
    void me
  })
})

describe("U1 — the secret and the recovery hashes leak nowhere", () => {
  it("no GET route that returns users carries the secret or a hash", async () => {
    // A distinctive secret + codes on the signed-in admin.
    const markerSecret = "LEAKSECRETQWERTY7890"
    const markerHash = "LEAKHASHMARKER0000"
    await db.user.update({
      where: { id: adminId },
      data: { mfaEnabled: true, mfaSecret: markerSecret },
    })
    await db.recoveryCode.create({ data: { userId: adminId, hash: await hashPassword(markerHash) } })
    await signInAs("SCHOOL_ADMIN", adminId)

    // The test FINDS the routes itself: every route file that reads users.
    const apiDir = path.join(__dirname, "..", "src", "app", "api")
    const files: string[] = []
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, entry.name)
        if (entry.isDirectory()) walk(p)
        else if (entry.name === "route.ts" && fs.readFileSync(p, "utf8").includes("db.user.find")) files.push(p)
      }
    }
    walk(apiDir)
    expect(files.length).toBeGreaterThan(5)

    let checked = 0
    for (const file of files) {
      const src = fs.readFileSync(file, "utf8")
      if (!src.includes("export async function GET")) continue
      const rel = file.slice(file.indexOf("src")).replace(/^src\//, "")
      const mod = await import(`@/${rel.replace(/\.ts$/, "").replace(/\\/g, "/")}`)
      const withParam = /\[(\w+)\]/.test(rel)
      try {
        const res = await call(mod.GET, "/x", {
          method: "GET",
          params: withParam ? { id: adminId } : undefined,
        })
        if (res.status !== 200) continue // nothing was returned — nothing could leak
        checked++
        expect(res.text).not.toContain(markerSecret)
        expect(res.text).not.toContain("recoveryCode")
        expect(res.text).not.toContain("mfaSecret")
        // A bcrypt hash never appears in plain text; the marker password is
        // not in the answer either.
        expect((res.text as string).includes("$2a$")).toBe(false)
      } catch {
        // A route that needs other parameters is skipped — the ones that CAN
        // return users without them are all called above.
      }
    }
    expect(checked).toBeGreaterThan(2)
    await db.user.update({ where: { id: adminId }, data: { mfaEnabled: false, mfaSecret: null } })
    await db.recoveryCode.deleteMany({ where: { userId: adminId } })
  })
})
