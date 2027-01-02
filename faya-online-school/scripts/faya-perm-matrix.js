#!/usr/bin/env node
/**
 * Phase 9 - P9-07 Permission matrix test.
 * Logs in as every seeded role user and probes read-only endpoints,
 * printing the observed matrix and validating high-confidence invariants
 * (who must be allowed, who must be denied), plus a parent-scoping runtime
 * check for the Phase 9 students-route remediation. Exit 1 on any violation.
 */
const BASE = process.env.BASE || "http://localhost:3000"
const PASSWORD = "Faya@2026"

const USERS = [
  ["SUPER_ADMIN", "superadmin@faya.school"],
  ["SCHOOL_ADMIN", "admin@faya.school"],
  ["PRINCIPAL", "principal@faya.school"],
  ["VICE_PRINCIPAL", "vice.principal@faya.school"],
  ["EXAM_OFFICER", "exam.officer@faya.school"],
  ["COUNSELOR", "counselor@faya.school"],
  ["ACADEMIC_MANAGER", "academic@faya.school"],
  ["TEACHER", "teacher@faya.school"],
  ["STUDENT", "student@faya.school"],
  ["PARENT", "parent@faya.school"],
  ["ACCOUNTANT", "accountant@faya.school"],
  ["ADMISSION_OFFICER", "admission@faya.school"],
  ["HR_MANAGER", "hr@faya.school"],
  ["LIBRARIAN", "librarian@faya.school"],
  ["IT_SUPPORT", "itsupport@faya.school"],
]

const PROBES = [
  ["auth/me", "/api/v1/auth/me"],
  ["students", "/api/v1/students"],
  ["admissions", "/api/v1/admissions"],
  ["classes", "/api/v1/classes"],
  ["grades", "/api/v1/grades"],
  ["attendance/summary", "/api/v1/attendance/summary"],
  ["finance", "/api/v1/finance"],
  ["finance/statements", "/api/v1/finance/statements"],
  ["hr/salaries", "/api/v1/hr/salaries"],
  ["hr/payroll-runs", "/api/v1/hr/payroll-runs"],
  ["library/books", "/api/v1/library/books"],
  ["exams", "/api/v1/exams"],
  ["events", "/api/v1/events"],
  ["notifications", "/api/v1/notifications"],
]

// Invariants: role -> endpoint key -> "allow" (2xx) | "deny" (401/403).
// PRINCIPAL hr:read is by design (rbac.ts line ~139): school leaders may read staff data.
const INVARIANTS = {
  SUPER_ADMIN: { students: "allow", finance: "allow", "hr/salaries": "allow", "library/books": "allow", admissions: "allow", grades: "allow" },
  SCHOOL_ADMIN: { students: "allow", finance: "allow", admissions: "allow", "hr/salaries": "allow" },
  PRINCIPAL: { students: "allow", grades: "allow", "hr/salaries": "allow", "finance/statements": "deny" },
  VICE_PRINCIPAL: { students: "allow", grades: "allow", "hr/salaries": "deny", "finance/statements": "deny" },
  EXAM_OFFICER: { exams: "allow", grades: "allow", "hr/salaries": "deny", finance: "deny" },
  COUNSELOR: { students: "allow", grades: "allow", "hr/salaries": "deny", finance: "deny" },
  ACADEMIC_MANAGER: { grades: "allow", exams: "allow", "hr/salaries": "deny" },
  TEACHER: { grades: "allow", "hr/salaries": "deny", "finance/statements": "deny" },
  STUDENT: { students: "deny", "hr/salaries": "deny", finance: "deny", admissions: "deny", grades: "allow" },
  PARENT: { "hr/salaries": "deny", admissions: "deny", grades: "allow" },
  ACCOUNTANT: { finance: "allow", "finance/statements": "allow", "hr/salaries": "deny", grades: "deny" },
  ADMISSION_OFFICER: { admissions: "allow", "hr/salaries": "deny", finance: "deny" },
  HR_MANAGER: { "hr/salaries": "allow", "hr/payroll-runs": "allow", grades: "deny" },
  LIBRARIAN: { "library/books": "allow", "hr/salaries": "deny", grades: "deny" },
  IT_SUPPORT: { "hr/salaries": "deny", finance: "deny", students: "deny" },
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function login(email) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(`${BASE}/api/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: PASSWORD }),
    })
    if (res.status === 429) {
      await sleep(15_000) // login rate limit: 10/min/IP — pace and retry
      continue
    }
    const setCookie = res.headers.get("set-cookie") || ""
    const token = /faya_session=[^;]+/.exec(setCookie)?.[0]
    if (!token) throw new Error(`login failed for ${email}: ${res.status}`)
    return token
  }
  throw new Error(`login rate-limited for ${email} after retries`)
}

// Login pass (paced): collect cookies.
import { DatabaseSync } from "node:sqlite"
const dbRead = new DatabaseSync("../db/custom.db", { readOnly: true })
const termId = dbRead.prepare("SELECT id FROM Term LIMIT 1").get()?.id
const classSubjectId = dbRead.prepare("SELECT id FROM ClassSubject LIMIT 1").get()?.id
const ownStudentId =
  dbRead.prepare("SELECT s.id sid FROM User u JOIN Student s ON s.userId=u.id WHERE u.email='student@faya.school'").get()?.sid
const childStudentId =
  dbRead.prepare("SELECT s.id sid FROM User u JOIN Guardian g ON g.userId=u.id JOIN StudentGuardian sg ON sg.guardianId=g.id JOIN Student s ON s.id=sg.studentId WHERE u.email='parent@faya.school' LIMIT 1").get()?.sid
// A class-subject actually assigned to the TEACHER (grades probe must target
// their own class or the scope check correctly 403s).
const teacherCsId =
  dbRead.prepare("SELECT cs.id FROM ClassSubject cs JOIN Employee e ON e.id=cs.teacherId JOIN User u ON u.id=e.userId WHERE u.email='teacher@faya.school' LIMIT 1").get()?.id
const anyStudentId = dbRead.prepare("SELECT id FROM Student LIMIT 1").get()?.id
console.log("probe ids:", { termId, classSubjectId, teacherCsId, ownStudentId, childStudentId, anyStudentId })

const cookies = {}
for (const [role, email] of USERS) {
  cookies[role] = await login(email)
  await sleep(6_500) // stay under the 10-login/min/IP limit
}

// grades: staff view per class-subject; students/parents only their own record.
// finance/statements: requires any studentId.
function probeUrl(role, key, path) {
  const sep = path.includes("?") ? "&" : "?"
  if (key === "grades" && termId) {
    if (role === "STUDENT" && ownStudentId) return `${path}${sep}termId=${termId}&studentId=${ownStudentId}`
    if (role === "PARENT" && childStudentId) return `${path}${sep}termId=${termId}&studentId=${childStudentId}`
    if (role === "TEACHER" && teacherCsId) return `${path}${sep}termId=${termId}&classSubjectId=${teacherCsId}`
    if (classSubjectId) return `${path}${sep}termId=${termId}&classSubjectId=${classSubjectId}`
  }
  if (key === "finance/statements" && anyStudentId) return `${path}${sep}studentId=${anyStudentId}`
  return path
}

// Probe pass
const out = {}
for (const [role] of USERS) {
  out[role] = {}
  for (const [key, path] of PROBES) {
    try {
      const res = await fetch(`${BASE}${probeUrl(role, key, path)}`, { headers: { Cookie: cookies[role] } })
      out[role][key] = res.status
    } catch {
      out[role][key] = "ERR"
    }
  }
}

const verdict = (s) => (typeof s === "number" && s < 300 ? "ALLOW" : s === 401 || s === 403 ? "DENY" : `HTTP${s}`)

// Matrix printout
const keys = PROBES.map((p) => p[0])
console.log(["ROLE".padEnd(18), ...keys.map((k) => k.slice(0, 12).padEnd(13))].join(""))
for (const [role] of USERS) {
  console.log([role.padEnd(18), ...keys.map((k) => verdict(out[role][k]).slice(0, 12).padEnd(13))].join(""))
}

// Invariant validation
let failures = 0
console.log("\n=== INVARIANT CHECKS ===")
for (const [role, rules] of Object.entries(INVARIANTS)) {
  for (const [key, expect] of Object.entries(rules)) {
    const actual = verdict(out[role][key])
    const okFlag = expect === "allow" ? actual === "ALLOW" : actual === "DENY"
    if (!okFlag) failures++
    console.log(`${okFlag ? "PASS" : "FAIL"}  ${role} ${key} expect=${expect} actual=${actual}`)
  }
}

// Parent scoping runtime check: PARENT /students must return fewer rows than
// admin's (only their own children) after the Phase 9 remediation.
const countStudents = async (cookie) => {
  const res = await fetch(`${BASE}/api/v1/students`, { headers: { Cookie: cookie } })
  const body = await res.json().catch(() => null)
  return body?.data?.meta?.total ?? body?.data?.items?.length ?? -1
}
const parentTotal = await countStudents(cookies.PARENT)
const adminTotal = await countStudents(cookies.SUPER_ADMIN)
const scoped = parentTotal >= 0 && parentTotal < adminTotal
if (!scoped) failures++
console.log(`${scoped ? "PASS" : "FAIL"}  PARENT /students scoped to own children: parent=${parentTotal} admin=${adminTotal}`)

console.log(failures === 0 ? "\nRESULT: ALL INVARIANTS PASS" : `\nRESULT: ${failures} INVARIANT(S) FAILED`)
process.exit(failures === 0 ? 0 : 1)
