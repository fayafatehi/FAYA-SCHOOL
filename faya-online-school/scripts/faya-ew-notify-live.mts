// FUT-06 batch 3 live check: exercise the real notifyHighRiskStudents fan-out
// against the dev DB with a synthetic HIGH-risk row, verify dedupe on the
// second run, then clean up the created Notification rows.
import { PrismaClient } from "@prisma/client"
import { notifyHighRiskStudents, EW_NOTIFY_TYPE } from "../src/lib/early-warning-notify"
import type { RiskSignal } from "../src/lib/early-warning"
import type { EarlyWarningRow } from "../src/lib/early-warning-server"

const db = new PrismaClient()

async function main() {
  const student = await db.student.findFirst({
    where: { status: "ACTIVE" },
    select: { id: true, studentNo: true, fullName: true, fullNameAr: true, currentClass: { select: { id: true, name: true, nameAr: true } } },
  })
  if (!student) throw new Error("no active student in DB")

  const signals: RiskSignal[] = [
    { code: "ATTENDANCE_LOW", value: 58.3, threshold: 75, points: 30 },
    { code: "OVERDUE_ASSIGNMENTS", value: 4, threshold: 1, points: 25 },
    { code: "GRADE_DECLINE", value: 14.5, threshold: 10, points: 20 },
  ]
  const row: EarlyWarningRow = {
    studentId: student.id,
    studentNo: student.studentNo,
    fullName: student.fullName,
    fullNameAr: student.fullNameAr,
    classRoom: student.currentClass,
    level: "HIGH",
    score: 100,
    signals,
    metrics: { attendanceRate: 58.3, overdueCount: 4, overallGradeAvg: 55.2, recentGradeAvg: 40.7 },
  }

  const link = `/admin/students/${student.id}`
  const before = await db.notification.count({ where: { type: EW_NOTIFY_TYPE, link } })

  const first = await notifyHighRiskStudents([row])
  console.log("run1:", JSON.stringify(first))
  if (first.recipients <= 0 || first.notificationsCreated !== first.recipients || first.notifiedStudentNos.length !== 1) {
    throw new Error("fan-out did not create one notification per recipient")
  }

  const second = await notifyHighRiskStudents([row])
  console.log("run2:", JSON.stringify(second))
  if (second.notificationsCreated !== 0 || second.skippedStudentNos.length !== 1) {
    throw new Error("dedupe failed: second run created notifications")
  }

  const bellSample = await db.notification.findFirst({
    where: { type: EW_NOTIFY_TYPE, link },
    select: { title: true, titleAr: true, body: true, bodyAr: true },
  })
  console.log("bell sample:", JSON.stringify(bellSample))
  if (!bellSample?.titleAr || !bellSample.bodyAr) throw new Error("bilingual notification fields missing")

  // Cleanup: restore the pre-run state.
  const del = await db.notification.deleteMany({ where: { type: EW_NOTIFY_TYPE, link } })
  const after = await db.notification.count({ where: { type: EW_NOTIFY_TYPE, link } })
  console.log(`cleanup: deleted ${del.count} rows (pre-existing: ${before}, remaining: ${after})`)
  if (after !== before) throw new Error("cleanup did not restore the pre-run state")

  console.log("EW-NOTIFY LIVE CHECK PASSED")
}

main()
  .catch((e) => {
    console.error("FAILED:", e)
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())
