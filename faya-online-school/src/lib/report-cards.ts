// Report card snapshots (review finding R2).
//
// A published card must never change when grades change later. Every published
// card therefore has a ReportCardVersion row that holds the FULL card state —
// subject lines with averages and letters, total, average, rank and comment —
// and every reader (API, print page, document check) serves the newest
// version, never live grades.
//
// Two moments create snapshots:
//  - publishing a card records version 1 (the state families first saw);
//  - a correction (POST /versions) records a new version recalculated from
//    the current gradebook, with a reason.
// A published card that predates versions (or a legacy version row without
// lines) is snapshotted lazily on its first read, so older databases freeze
// too without losing data.

import type { PrismaClient } from "@prisma/client"

import { db } from "@/lib/prisma"
import { letterFromPct, weightedAverage } from "@/lib/grading"

type Tx = Pick<PrismaClient, "reportCardVersion" | "gradeRecord" | "classSubject" | "enrollment" | "student">

/** One subject line of a card, as stored in the version and served to readers. */
export interface CardLine {
  classSubjectId: string
  subject: { name: string; nameAr: string | null }
  recordCount: number
  weighted: boolean
  average: number
  letter: string
}

/** The subject lines for a student's term, built from the current gradebook. */
export async function buildSubjectLines(tx: Tx, studentId: string, termId: string): Promise<CardLine[]> {
  const records = await tx.gradeRecord.findMany({
    where: { studentId, termId },
    include: { classSubject: { select: { id: true, weights: true, subject: { select: { name: true, nameAr: true } } } } },
  })

  const bySubject = new Map<
    string,
    { name: string; nameAr: string | null; weights: Record<string, number> | null; records: { type: string; score: number; maxScore: number }[] }
  >()
  for (const r of records) {
    const agg = bySubject.get(r.classSubjectId) ?? {
      name: r.classSubject.subject.name,
      nameAr: r.classSubject.subject.nameAr,
      weights: r.classSubject.weights ? (JSON.parse(r.classSubject.weights) as Record<string, number>) : null,
      records: [],
    }
    agg.records.push({ type: r.type, score: r.score, maxScore: r.maxScore })
    bySubject.set(r.classSubjectId, agg)
  }

  return [...bySubject.entries()].map(([classSubjectId, agg]) => {
    const average = Math.round(weightedAverage(agg.records, agg.weights) * 10) / 10
    return {
      classSubjectId,
      subject: { name: agg.name, nameAr: agg.nameAr },
      recordCount: agg.records.length,
      weighted: !!agg.weights,
      average,
      letter: letterFromPct(average),
    }
  })
}

/** Total (sum of scores) and average (mean of subject percentages) from the current gradebook. */
export async function currentTotals(tx: Tx, studentId: string, termId: string): Promise<{ totalScore: number; average: number }> {
  const records = await tx.gradeRecord.findMany({
    where: { studentId, termId },
    select: { score: true, maxScore: true, type: true, classSubject: { select: { id: true, weights: true } } },
  })
  const bySubject = new Map<string, { weights: Record<string, number> | null; records: { type: string; score: number; maxScore: number }[] }>()
  let totalScore = 0
  for (const r of records) {
    const agg = bySubject.get(r.classSubject.id) ?? {
      weights: r.classSubject.weights ? (JSON.parse(r.classSubject.weights) as Record<string, number>) : null,
      records: [],
    }
    agg.records.push({ type: r.type, score: r.score, maxScore: r.maxScore })
    bySubject.set(r.classSubject.id, agg)
    totalScore += r.score
  }
  const subjectPcts = [...bySubject.values()].map((agg) => weightedAverage(agg.records, agg.weights))
  const average = subjectPcts.length > 0 ? Math.round((subjectPcts.reduce((s, p) => s + p, 0) / subjectPcts.length) * 10) / 10 : 0
  return { totalScore, average }
}

/**
 * The student's rank within their class for the term, from the current
 * gradebook — the same competition ranking the generator uses (ties share the
 * better rank). Other students' cards are only read, never written.
 */
export async function currentRank(tx: Tx, studentId: string, termId: string, classRoomId: string | null): Promise<number | null> {
  if (!classRoomId) return null
  const enrollments = await tx.enrollment.findMany({
    where: { classRoomId, status: "ACTIVE" },
    select: { studentId: true },
  })
  const records = await tx.gradeRecord.findMany({
    where: { studentId: { in: enrollments.map((e) => e.studentId) }, termId, classSubject: { classRoomId } },
    select: { studentId: true, score: true, maxScore: true, type: true, classSubject: { select: { id: true, weights: true } } },
  })
  const weightsByCs = new Map<string, Record<string, number> | null>()
  for (const cs of await tx.classSubject.findMany({ where: { classRoomId }, select: { id: true, weights: true } })) {
    weightsByCs.set(cs.id, cs.weights ? (JSON.parse(cs.weights) as Record<string, number>) : null)
  }
  const byStudent = new Map<string, { records: { type: string; score: number; maxScore: number }[]; weights: Record<string, number> | null }>()
  for (const r of records) {
    const agg = byStudent.get(r.studentId) ?? { records: [], weights: weightsByCs.get(r.classSubject.id) ?? null }
    agg.records.push({ type: r.type, score: r.score, maxScore: r.maxScore })
    byStudent.set(r.studentId, agg)
  }
  const averages = [...byStudent.entries()]
    .map(([sid, agg]) => ({ sid, pct: weightedAverage(agg.records, agg.weights) }))
    .sort((a, b) => b.pct - a.pct)
  let rank: number | null = null
  let lastPct: number | null = null
  let lastRank = 0
  for (let i = 0; i < averages.length; i++) {
    const rankHere = lastPct !== null && averages[i].pct === lastPct ? lastRank : i + 1
    lastPct = averages[i].pct
    lastRank = rankHere
    if (averages[i].sid === studentId) {
      rank = rankHere
      break
    }
  }
  return rank
}

/** What one version of a card remembers. */
export interface CardSnapshot {
  lines: CardLine[]
  totalScore: number | null
  average: number | null
  rank: number | null
  comment: string | null
}

/** Parses a stored version's lines; legacy rows without lines answer null. */
export function parseVersionLines(raw: string | null): CardLine[] | null {
  if (!raw) return null
  try {
    return JSON.parse(raw) as CardLine[]
  } catch {
    return null
  }
}

/**
 * Writes one version row from the CURRENT gradebook (lines, total, average)
 * plus the given totals. Must run inside the caller's transaction together
 * with the card update, so a card is never changed without its version.
 */
export async function snapshotVersion(
  tx: Tx,
  cardId: string,
  version: number,
  reason: string,
  data: CardSnapshot & { publishedAt?: Date | null; createdById?: string | null }
) {
  return tx.reportCardVersion.create({
    data: {
      cardId,
      version,
      reason,
      lines: JSON.stringify(data.lines),
      totalScore: data.totalScore,
      average: data.average,
      rank: data.rank,
      comment: data.comment,
      publishedAt: data.publishedAt ?? null,
      createdById: data.createdById ?? null,
    },
  })
}

/** The card's newest version row, or null when it has none yet. */
export async function newestVersion(tx: Tx, cardId: string) {
  return tx.reportCardVersion.findFirst({
    where: { cardId },
    orderBy: { version: "desc" },
  })
}

/**
 * Freezes a published card that has no version yet as version 1 — its present
 * state, with the subject lines built at this moment. Used lazily by readers
 * so cards published before versioning also stop following live grades.
 * Safe to race: the unique (cardId, version) lets only one snapshot win.
 */
export async function ensurePublishedSnapshot(card: { id: string; termId: string; studentId: string; publishedAt: Date | null; totalScore: number | null; average: number | null; rank: number | null; comment: string | null }): Promise<void> {
  if (!card.publishedAt) return
  const existing = await newestVersion(db, card.id)
  if (existing) return
  const lines = await buildSubjectLines(db, card.studentId, card.termId)
  try {
    await db.$transaction(async (tx) => {
      await snapshotVersion(tx, card.id, 1, "First publication", {
        lines,
        totalScore: card.totalScore,
        average: card.average,
        rank: card.rank,
        comment: card.comment,
        publishedAt: card.publishedAt,
      })
    })
  } catch {
    // A concurrent reader snapshotted first — that row is identical in spirit.
  }
}
