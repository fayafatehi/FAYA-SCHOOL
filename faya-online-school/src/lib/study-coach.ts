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
import type { RiskLevel, RiskSignal } from "@/lib/early-warning"

export interface CoachAction {
  code: string
  text: string
  textAr: string
}

export interface CoachSubject {
  name: string
  nameAr: string
  avgPct: number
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
  level: RiskLevel
  score: number
  headline: string
  headlineAr: string
  actions: CoachAction[]
  weakestSubjects: CoachSubject[]
  nextDue: CoachDueItem[]
}

const HEADLINES: Record<RiskLevel, { en: string; ar: string }> = {
  HIGH: {
    en: "Some subjects need attention right now — here is a focused plan.",
    ar: "بعض المواد تحتاج إلى تركيز الآن — إليك خطة مركزة.",
  },
  MEDIUM: {
    en: "A few signals of difficulty appeared — small steps now prevent bigger gaps.",
    ar: "ظهرت بعض إشارات الصعوبة — خطوات صغيرة الآن تمنع فجوات أكبر.",
  },
  LOW: {
    en: "You are on track — keep the momentum going.",
    ar: "أنت على المسار الصحيح — حافظ على هذا التقدم.",
  },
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

/**
 * One coach card per student. Weakest subjects come from the student's
 * GradeRecords (avg % per subject, only below 70%); nextDue lists up to 3
 * published assignments in the student's class due from now on.
 */
export async function buildStudyCoachCards(students: EarlyWarningStudentRef[]): Promise<CoachCard[]> {
  if (students.length === 0) return []
  const { rows } = await computeEarlyWarningRows(students)
  const cards: CoachCard[] = []

  for (const row of rows) {
    const [gradeRows, upcoming] = await Promise.all([
      db.gradeRecord.findMany({
        where: { studentId: row.studentId },
        select: {
          score: true,
          maxScore: true,
          classSubject: { select: { subject: { select: { name: true, nameAr: true } } } },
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

    // Weakest subjects: average score % per subject, only those below 70%.
    const bySubject = new Map<string, { name: string; nameAr: string; sum: number; n: number }>()
    for (const g of gradeRows) {
      if (g.maxScore <= 0) continue
      const key = g.classSubject.subject.name
      const cur = bySubject.get(key) ?? { name: g.classSubject.subject.name, nameAr: g.classSubject.subject.nameAr, sum: 0, n: 0 }
      cur.sum += (g.score / g.maxScore) * 100
      cur.n += 1
      bySubject.set(key, cur)
    }
    const weakest: CoachSubject[] = [...bySubject.values()]
      .map((s) => ({ name: s.name, nameAr: s.nameAr, avgPct: Math.round((s.sum / s.n) * 10) / 10 }))
      .filter((s) => s.avgPct < 70)
      .sort((a, b) => a.avgPct - b.avgPct)
      .slice(0, 2)

    cards.push({
      studentId: row.studentId,
      studentNo: row.studentNo,
      fullName: row.fullName,
      fullNameAr: row.fullNameAr,
      level: row.level,
      score: row.score,
      headline: HEADLINES[row.level].en,
      headlineAr: HEADLINES[row.level].ar,
      actions: buildCoachActions(row.signals, {
        weakestSubjectsEn: weakest.map((s) => s.name),
        weakestSubjectsAr: weakest.map((s) => s.nameAr),
      }),
      weakestSubjects: weakest,
      nextDue: upcoming
        .filter((a) => a.dueDate !== null)
        .map((a) => ({ title: a.title, titleAr: a.titleAr, dueDate: (a.dueDate as Date).toISOString() })),
    })
  }

  return cards
}
