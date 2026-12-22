// Phase 4 API smoke verification: absence approval -> guardian notification,
// leave apply + approve -> auto LEAVE days, public admission -> tracking.
const BASE = "http://localhost:3000/api/v1"

async function req(path, opts = {}, cookie = null) {
  const res = await fetch(BASE + path, {
    ...opts,
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { Cookie: cookie } : {}),
      ...(opts.headers ?? {}),
    },
  })
  const body = await res.json().catch(() => null)
  const setCookies = res.headers.getSetCookie?.() ?? []
  return { status: res.status, body, setCookies }
}

function cookieFrom(setCookies) {
  return setCookies.map((c) => c.split(";")[0]).join("; ")
}

async function main() {
  // 1. admin login
  const login = await req("/auth/login", { method: "POST", body: JSON.stringify({ email: "superadmin@faya.school", password: "Faya@2026" }) })
  const cookie = cookieFrom(login.setCookies)
  console.log("admin login:", login.status, "cookie?", !!cookie)

  // 2. absence approval -> guardian notification
  const queue = await req("/attendance/absences?approvalStatus=PENDING", {}, cookie)
  const first = queue.body?.data?.items?.[0]
  if (first) {
    const dec = await req(`/attendance/absences/${first.id}`, { method: "PATCH", body: JSON.stringify({ decision: "APPROVED", reason: "Verified with guardian" }) }, cookie)
    console.log("absence approve:", dec.status, dec.body?.data ?? dec.body?.error?.message)
  } else {
    console.log("no pending absences in queue")
  }

  // 3. leave request as HR (has own employee profile), approve by admin -> LEAVE days auto-filled
  const hrLogin = await req("/auth/login", { method: "POST", body: JSON.stringify({ email: "hr@faya.school", password: "Faya@2026" }) })
  const hrCookie = cookieFrom(hrLogin.setCookies)
  console.log("hr login:", hrLogin.status)
  const apply = await req("/leave-requests", { method: "POST", body: JSON.stringify({ type: "ANNUAL", startDate: "2027-01-10", endDate: "2027-01-12", reason: "Family travel" }) }, hrCookie)
  console.log("leave apply:", apply.status, apply.body?.data ?? apply.body?.error?.message)
  if (apply.body?.data?.id) {
    const appr = await req(`/leave-requests/${apply.body.data.id}`, { method: "PATCH", body: JSON.stringify({ status: "APPROVED" }) }, cookie)
    console.log("leave approve (admin):", appr.status, appr.body?.data ?? appr.body?.error?.message)
    const att = await req("/staff-attendance?date=2027-01-10", {}, cookie)
    const leaveRow = att.body?.data?.items?.find((r) => r.record?.status === "LEAVE")
    console.log("LEAVE day auto-filled:", !!leaveRow)
  }

  // 4. public admission -> tracking round trip
  const adm = await req("/admissions", { method: "POST", body: JSON.stringify({ fullName: "Test Applicant", gender: "MALE", dateOfBirth: "2015-05-01", parentName: "Test Parent", parentPhone: "+967771234567" }) })
  console.log("public admission:", adm.status, adm.body?.data ?? adm.body?.error?.message)
  if (adm.body?.data?.applicationNo) {
    const track = await req(`/admissions/lookup?applicationNo=${adm.body.data.applicationNo}&phone=+967771234567`)
    console.log("track:", track.status, track.body?.data?.application?.status ?? track.body?.error?.message)
    const badTrack = await req(`/admissions/lookup?applicationNo=${adm.body.data.applicationNo}&phone=+967999999999`)
    console.log("track with wrong phone (expect 404):", badTrack.status)
  }
}

main().catch((e) => {
  console.error("SMOKE FAIL:", e.message)
  process.exit(1)
})
