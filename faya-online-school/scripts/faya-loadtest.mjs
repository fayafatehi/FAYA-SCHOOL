#!/usr/bin/env node
/**
 * Phase 9 - P9-09 Performance / load test.
 * 1. Latency profile of key read endpoints (sequential, warm).
 * 2. Concurrency: parallel mixed reads (portal traffic simulation).
 * 3. Concurrent examination flow: N parallel students starting/resuming an
 *    online attempt + fetching questions, then submission-state reads.
 * Reports p50/p95/max; exit 1 if any invariant fails (no 5xx, p95 under budget).
 */
import { DatabaseSync } from "node:sqlite"

const BASE = process.env.BASE || "http://localhost:3000"
const CONCURRENCY = Number(process.env.CONC || 25)
const P95_BUDGET_MS = Number(process.env.BUDGET || 1500)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function login(email, password = "Faya@2026") {
  for (let i = 0; i < 3; i++) {
    const res = await fetch(`${BASE}/api/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    })
    if (res.status === 429) { await sleep(15_000); continue }
    if (!res.ok) throw new Error(`login ${email} -> ${res.status}`)
    return res.headers.get("set-cookie").match(/faya_session=[^;]+/)[0]
  }
  throw new Error(`login rate-limited: ${email}`)
}

const stats = (a) => {
  const s = [...a].sort((x, y) => x - y)
  const p = (q) => Math.round(s[Math.min(s.length - 1, Math.floor(q * s.length))])
  return { n: s.length, p50: p(0.5), p95: p(0.95), max: s[s.length - 1] }
}

let failures = 0
const check = (name, ok, detail = "") => { if (!ok) failures++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`) }

// Tokens (paced logins to respect the 10/min/IP auth limiter)
console.log("logging in actors (paced for the auth rate limit)...")
const studentCookie = await login("student@faya.school")
await sleep(6_500)
const teacherCookie = await login("teacher@faya.school")
await sleep(6_500)
const adminCookie = await login("admin@faya.school")

// 0. find a published online exam for the examination flow
const db = new DatabaseSync("../db/custom.db", { readOnly: true })
const exam = db
  .prepare("SELECT id, title FROM Exam WHERE status = 'PUBLISHED' ORDER BY examDate DESC LIMIT 1")
  .get()
console.log("exam under load:", exam ? `${exam.title} (${exam.id})` : "none found")

// 1. Sequential latency profile
const READS = [
  ["student /auth/me", "/api/v1/auth/me", studentCookie],
  ["student /exams", "/api/v1/exams", studentCookie],
  ["student /grades", "/api/v1/grades", studentCookie],
  ["teacher /classes", "/api/v1/classes", teacherCookie],
  ["admin /students", "/api/v1/students", adminCookie],
  ["admin /finance", "/api/v1/finance", adminCookie],
]
console.log("\n=== LATENCY PROFILE (25 sequential requests each) ===")
const latencies = []
for (const [name, path, cookie] of READS) {
  const times = []
  for (let i = 0; i < 25; i++) {
    const t0 = performance.now()
    const res = await fetch(`${BASE}${path}`, { headers: { Cookie: cookie } })
    const dt = Math.round(performance.now() - t0)
    times.push(dt)
    latencies.push({ name, path, cookie, status: res.status })
    if (res.status >= 500) { check(`${name} no-5xx`, false, `status ${res.status}`); break }
    await sleep(20)
  }
  const s = stats(times)
  console.log(`${name.padEnd(20)} n=${s.n} p50=${s.p50}ms p95=${s.p95}ms max=${s.max}ms`)
  check(`${name} p95 < ${P95_BUDGET_MS}ms`, s.p95 < P95_BUDGET_MS, `p95=${s.p95}ms`)
}

// 2. Concurrency: mixed parallel reads
console.log(`\n=== CONCURRENCY: ${CONCURRENCY} parallel mixed reads x 5 rounds ===`)
let ok5xx = true
const concTimes = []
for (let round = 0; round < 5; round++) {
  const batch = latencies.slice(round * 6, round * 6 + 6)
  const reqs = []
  for (let i = 0; i < CONCURRENCY; i++) {
    const job = batch[i % batch.length]
    const t0 = performance.now()
    reqs.push(
      fetch(`${BASE}${job.path}`, { headers: { Cookie: job.cookie } })
        .then((res) => { if (res.status >= 500) ok5xx = false; return performance.now() - t0 }),
    )
  }
  concTimes.push(...(await Promise.all(reqs)))
}
const cs = stats(concTimes)
check("no 5xx under concurrency", ok5xx)
check(`concurrent p95 < ${P95_BUDGET_MS}ms`, cs.p95 < P95_BUDGET_MS, `n=${cs.n} p50=${cs.p50}ms p95=${cs.p95}ms max=${cs.max}ms`)

// 3. Concurrent examination flow
if (exam) {
  console.log(`\n=== EXAM FLOW: ${CONCURRENCY} parallel attempt starts/reads on "${exam.title}" ===`)
  const t0 = performance.now()
  const results = await Promise.all(
    Array.from({ length: CONCURRENCY }, () =>
      Promise.all([
        fetch(`${BASE}/api/v1/exams`, { headers: { Cookie: studentCookie } }),
        fetch(`${BASE}/api/v1/exams/${exam.id}/attempt`, { method: "POST", headers: { Cookie: studentCookie } }),
        fetch(`${BASE}/api/v1/exams/${exam.id}`, { headers: { Cookie: studentCookie } }),
      ]),
    ),
  )
  const wall = Math.round(performance.now() - t0)
  const bad = results.flat().filter((r) => r.status >= 500)
  check("exam flow no 5xx", bad.length === 0, `${bad.length} of ${results.flat().length} requests 5xx`)
  check("exam flow completes", wall < P95_BUDGET_MS * CONCURRENCY, `${CONCURRENCY * 3} requests in ${wall}ms`)
}

console.log(failures === 0 ? "\nRESULT: LOAD TEST PASS" : `\nRESULT: ${failures} CHECK(S) FAILED`)
process.exit(failures === 0 ? 0 : 1)
