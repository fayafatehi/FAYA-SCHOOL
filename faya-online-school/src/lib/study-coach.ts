// FUT-04 batch 1: rule-based study coach.
//
// The app has no LLM credentials configured (.env holds only DATABASE_URL,
// AUTH_SECRET and the VAPID keys, and no AI SDK is installed), so the coach
// is a deterministic, auditable rule engine over the student's real data:
// FUT-06 early-warning signals, weakest graded subjects and upcoming
// homework. buildCoachActions() is pure and unit-tested; buildStudyCoachCards()
// gathers the DB context. A future LLM adapter (FUT-04 batch 2+) can consume
// the same payload as prompt context — nothing here pretends to be a model.
import { db } from "@/lib/prisma"
import { computeEarlyWarningRows, type EarlyWarningStudentRef } from "@/lib/early-warning-server"
import type { RiskSignal } from "@/lib/early-warning"

export interface CoachAction {
  code: string
  text: string
  textAr: string
}

export interface CoachSubject {
  name: string
  nameAr: string
  avgPct: number
  /** C7 — the named review content for this subject: the student's lowest-scored
   * graded assignment, or the published exam title when no graded homework
   * exists; null when neither is on record. */
  review: { title: string; titleAr: string | null } | null
}

export interface CoachDueItem {
  title: string
  titleAr: string | null
  dueDate: string
}

export interface CoachCard {
  studentId: string
  studentNo: string
  fullName: string
  fullNameAr: string | null
  headline: string
  headlineAr: string
  actions: CoachAction[]
  weakestSubjects: CoachSubject[]
  nextDue: CoachDueItem[]
}

// Families read these. They say whether there is something to do, and never
// how the school rates the student: risk levels and scores stay with staff.
const HEADLINE_STEPS = {
  en: "Here are the next steps that help the most right now.",
  ar: "هذه هي الخطوات الأكثر فائدة الآن.",
}
const HEADLINE_ON_TRACK = {
  en: "You are on track — keep the momentum going.",
  ar: "أنت على المسار الصحيح — حافظ على هذا التقدم.",
}

/**
 * Pure rule mapping: FUT-06 signals → concrete study actions, in signal
 * order so the strongest signal gets the first step. Subject names come
 * from the student's weakest graded subjects (avgPct < 70).
 */
export function buildCoachActions(
  signals: RiskSignal[],
  opts: { weakestSubjectsEn: string[]; weakestSubjectsAr: string[] }
): CoachAction[] {
  const actions: CoachAction[] = []
  for (const s of signals) {
    switch (s.code) {
      case "ATTENDANCE_LOW":
        actions.push({
          code: s.code,
          text: `Attend every class this week — attendance is at ${s.value}%, and missed lessons compound quickly.`,
          textAr: `احضر جميع الحصص هذا الأسبوع — نسبة الحضور ${s.value}%، والحصص المفقودة تتراكم سريعًا.`,
        })
        break
      case "OVERDUE_ASSIGNMENTS":
        actions.push({
          code: s.code,
          text: `Clear ${s.value} past-due assignment(s) today, oldest first — late work usually loses the fewest points.`,
          textAr: `أنجز ${s.value} واجبًا متأخرًا اليوم بدءًا بالأقدم — العمل المتأخر عادةً يخسر أقل الدرجات.`,
        })
        break
      case "MISSING_SUBMISSIONS":
        actions.push({
          code: s.code,
          text: `Submit the missing homework — ${Math.round(s.value * 100)}% of recent homework is missing.`,
          textAr: `سلّم الواجبات الناقصة — ${Math.round(s.value * 100)}% من الواجبات الأخيرة لم تُسلَّم.`,
        })
        break
      case "GRADE_DECLINE":
        actions.push({
          code: s.code,
          text: `Grades dropped ${s.value} points recently — rework the last two topics before the next quiz and ask about the retake policy.`,
          textAr: `انخفضت الدرجات ${s.value} نقطة مؤخرًا — أعد مراجعة آخر موضوعين قبل الاختبار القادم واسأل عن سياسة إعادة الاختبار.`,
        })
        break
      case "LOW_GRADES":
        if (opts.weakestSubjectsEn.length > 0) {
          actions.push({
            code: s.code,
            text: `Book focused practice on ${opts.weakestSubjectsEn.join(" and ")}, starting with the lowest average.`,
            textAr: `خصص وقتًا للتدريب على ${opts.weakestSubjectsAr.join(" و ")} بدءًا بالأدنى متوسطًا.`,
          })
        } else {
          actions.push({
            code: s.code,
            text: "Set a weekly review slot for your lowest-scoring subjects.",
            textAr: "خصص وقتًا أسبوعيًا لمراجعة المواد الأدنى درجاتًا.",
          })
        }
        break
    }
  }
  return actions
}

export interface CoachCardOptions {
  /** C7 — subjects the viewer may coach for that student (their own subjects
   * in the class, or every subject of a homeroom class). Absent map or absent
   * entry = no restriction (the student's own coach). An empty set shows no
   * subject at all. */
  allowedSubjectIdsByStudent?: Map<string, Set<string>>
}

/**
 * One coach card per student. Weakest subjects come from the student's
 * GradeRecords (avg % per subject, only below 70%), narrowed to the viewer's
 * subjects when an allowed set is given; nextDue lists up to 3 published
 * assignments in the student's class due from now on.
 */
export async function buildStudyCoachCards(
  students: EarlyWarningStudentRef[],
  opts?: CoachCardOptions
): Promise<CoachCard[]> {
  if (students.length === 0) return []
  const { rows } = await computeEarlyWarningRows(students)
  const cards: CoachCard[] = []
  const assignmentTitles = new Map<string, { title: string; titleAr: string | null }>()
  const examTitles = new Map<string, { title: string; titleAr: string | null }>()

  for (const row of rows) {
    const allowed = opts?.allowedSubjectIdsByStudent?.get(row.studentId) ?? null
    const [gradeRows, upcoming] = await Promise.all([
      db.gradeRecord.findMany({
        where: { studentId: row.studentId },
        select: {
          score: true,
          maxScore: true,
          sourceKey: true,
          classSubject: { select: { subjectId: true, subject: { select: { name: true, nameAr: true } } } },
        },
      }),
      row.classRoom
        ? db.assignment.findMany({
            where: { classRoomId: row.classRoom.id, status: "PUBLISHED", dueDate: { gte: new Date() } },
            orderBy: { dueDate: "asc" },
            take: 3,
            select: { title: true, titleAr: true, dueDate: true },
          })
        : Promise.resolve([] as { title: string; titleAr: string | null; dueDate: Date | null }[]),
    ])
    // C7 — a viewer who does not teach the subject never coaches it.
    const visible = allowed ? gradeRows.filter((g) => allowed.has(g.classSubject.subjectId)) : gradeRows

    // Weakest subjects: average score % per subject (C7: among the viewer's
    // subjects only), only those below 70%.
    const bySubject = new Map<string, { name: string; nameAr: string; sum: number; n: number }>()
    const rowsBySubject = new Map<string, typeof visible>()
    for (const g of visible) {
      if (g.maxScore <= 0) continue
      const key = g.classSubject.subjectId
      const cur = bySubject.get(key) ?? { name: g.classSubject.subject.name, nameAr: g.classSubject.subject.nameAr, sum: 0, n: 0 }
      cur.sum += (g.score / g.maxScore) * 100
      cur.n += 1
      bySubject.set(key, cur)
      rowsBySubject.set(key, [...(rowsBySubject.get(key) ?? []), g])
    }
    const weakestRaw = [...bySubject.entries()]
      .map(([subjectId, s]) => ({
        subjectId,
        name: s.name,
        nameAr: s.nameAr,
        avgPct: Math.round((s.sum / s.n) * 10) / 10,
        rows: rowsBySubject.get(subjectId) ?? [],
      }))
      .filter((s) => s.avgPct < 70)
      .sort((a, b) => a.avgPct - b.avgPct)
      .slice(0, 2)

    // C7 — name the review content: the student's lowest-scored GRADED
    // ASSIGNMENT of the subject (sourceKey submission:<assignmentId>:<studentId>),
    // else the lowest-scored PUBLISHED exam that graded it (sourceKey
    // exam:<examId>:<studentId>). Titles are resolved in one batch below.
    const neededAssignments = new Set<string>()
    const neededExams = new Set<string>()
    const pickedReview = new Map<string, { kind: "assignment" | "exam"; id: string } | null>()
    for (const s of weakestRaw) {
      const sourced = s.rows.filter((g): g is typeof g & { sourceKey: string } => g.sourceKey !== null)
      const hw = sourced
        .filter((g) => g.sourceKey.startsWith("submission:"))
        .sort((a, b) => a.score / a.maxScore - b.score / b.maxScore)[0]
      const ex = sourced
        .filter((g) => g.sourceKey.startsWith("exam:"))
        .sort((a, b) => a.score / a.maxScore - b.score / b.maxScore)[0]
      if (hw) {
        const id = hw.sourceKey.split(":")[1]
        neededAssignments.add(id)
        pickedReview.set(s.subjectId, { kind: "assignment", id })
      } else if (ex) {
        const id = ex.sourceKey.split(":")[1]
        neededExams.add(id)
        pickedReview.set(s.subjectId, { kind: "exam", id })
      } else {
        pickedReview.set(s.subjectId, null)
      }
    }

    if (neededAssignments.size > 0) {
      const found = await db.assignment.findMany({
        where: { id: { in: [...neededAssignments] } },
        select: { id: true, title: true, titleAr: true },
      })
      for (const a of found) assignmentTitles.set(a.id, { title: a.title, titleAr: a.titleAr })
    }
    if (neededExams.size > 0) {
      // The spec names a PUBLISHED exam — a draft exam's grade row never names it.
      const found = await db.exam.findMany({
        where: { id: { in: [...neededExams] }, status: "PUBLISHED" },
        select: { id: true, title: true, titleAr: true },
      })
      for (const e of found) examTitles.set(e.id, { title: e.title, titleAr: e.titleAr })
    }

    const weakest: CoachSubject[] = weakestRaw.map((s) => {
      const pick = pickedReview.get(s.subjectId) ?? null
      const review = pick
        ? (pick.kind === "assignment" ? assignmentTitles.get(pick.id) : examTitles.get(pick.id)) ?? null
        : null
      return { name: s.name, nameAr: s.nameAr, avgPct: s.avgPct, review }
    })

    const actions = buildCoachActions(row.signals, {
      weakestSubjectsEn: weakest.map((s) => s.name),
      weakestSubjectsAr: weakest.map((s) => s.nameAr),
    })
    const headline = actions.length > 0 ? HEADLINE_STEPS : HEADLINE_ON_TRACK
    cards.push({
      studentId: row.studentId,
      studentNo: row.studentNo,
      fullName: row.fullName,
      fullNameAr: row.fullNameAr,
      headline: headline.en,
      headlineAr: headline.ar,
      actions,
      weakestSubjects: weakest,
      nextDue: upcoming
        .filter((a) => a.dueDate !== null)
        .map((a) => ({ title: a.title, titleAr: a.titleAr, dueDate: (a.dueDate as Date).toISOString() })),
    })
  }

  return cards
}
