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
// Cards published before versions existed are frozen once, right after the
// upgrade, by prisma/changes/2026-12-24-freeze-published-cards.ts. A card that
// slipped through is frozen the first time someone opens it.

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
      weights: parseWeights(r.classSubject.weights),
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

/** A subject's weights by assessment type, or null when it has none. */
function parseWeights(raw: string | null): Record<string, number> | null {
  return raw ? (JSON.parse(raw) as Record<string, number>) : null
}

export interface RankRecord {
  studentId: string
  classSubjectId: string
  type: string
  score: number
  maxScore: number
}

export interface RankedStudent {
  studentId: string
  totalScore: number
  average: number
  rank: number
}

/**
 * The one ranking of a class, used when cards are generated and when a card is
 * corrected, so a correction can never disagree with the cards beside it.
 * Each subject gives one percentage (with its own weights), the student's
 * average is the mean of those, rounded to one decimal, and students with the
 * same average share the better rank. Students without records are left out.
 */
export function rankStudents(records: RankRecord[], weightsBySubject: Map<string, Record<string, number> | null>): RankedStudent[] {
  const byStudent = new Map<string, { totalScore: number; subjects: Map<string, RankRecord[]> }>()
  for (const r of records) {
    const entry = byStudent.get(r.studentId) ?? { totalScore: 0, subjects: new Map<string, RankRecord[]>() }
    entry.totalScore += r.score
    entry.subjects.set(r.classSubjectId, [...(entry.subjects.get(r.classSubjectId) ?? []), r])
    byStudent.set(r.studentId, entry)
  }

  const sorted = [...byStudent.entries()]
    .map(([studentId, { totalScore, subjects }]) => {
      const pcts = [...subjects.entries()].map(([id, recs]) => weightedAverage(recs, weightsBySubject.get(id) ?? null))
      return { studentId, totalScore, average: Math.round((pcts.reduce((sum, p) => sum + p, 0) / pcts.length) * 10) / 10 }
    })
    .sort((x, y) => y.average - x.average)

  let lastRank = 0
  return sorted.map((row, i) => {
    lastRank = i > 0 && row.average === sorted[i - 1].average ? lastRank : i + 1
    return { ...row, rank: lastRank }
  })
}

/** Ranks the students enrolled in a class for a term, from the current gradebook. */
export async function rankClass(tx: Tx, termId: string, classRoomId: string): Promise<RankedStudent[]> {
  const [enrollments, classSubjects] = await Promise.all([
    tx.enrollment.findMany({ where: { classRoomId, status: "ACTIVE" }, select: { studentId: true } }),
    tx.classSubject.findMany({ where: { classRoomId }, select: { id: true, weights: true } }),
  ])
  if (enrollments.length === 0) return []
  const records = await tx.gradeRecord.findMany({
    where: { studentId: { in: enrollments.map((e) => e.studentId) }, termId, classSubject: { classRoomId } },
    select: { studentId: true, classSubjectId: true, type: true, score: true, maxScore: true },
  })
  return rankStudents(records, new Map(classSubjects.map((cs) => [cs.id, parseWeights(cs.weights)])))
}

/**
 * What a correction puts on the card: the same numbers Generate would give this
 * student today. Other students are only read, never written. A student who is
 * no longer ranked in the class (they left it, or the term belongs to an
 * earlier class) keeps the rank on the card and gets totals from their own
 * records.
 */
export async function currentStanding(
  tx: Tx,
  card: { studentId: string; termId: string; rank: number | null },
  classRoomId: string | null
): Promise<{ totalScore: number; average: number; rank: number | null }> {
  const ranked = classRoomId ? (await rankClass(tx, card.termId, classRoomId)).find((r) => r.studentId === card.studentId) : undefined
  if (ranked) return { totalScore: ranked.totalScore, average: ranked.average, rank: ranked.rank }

  const own = await tx.gradeRecord.findMany({
    where: { studentId: card.studentId, termId: card.termId },
    select: { studentId: true, classSubjectId: true, type: true, score: true, maxScore: true, classSubject: { select: { weights: true } } },
  })
  const [alone] = rankStudents(own, new Map(own.map((r) => [r.classSubjectId, parseWeights(r.classSubject.weights)])))
  return { totalScore: alone?.totalScore ?? 0, average: alone?.average ?? 0, rank: card.rank }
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
  data: CardSnapshot & { publishedAt?: Date | null; createdById?: string | null; createdAt?: Date }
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
      createdAt: data.createdAt,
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

/** The card columns a snapshot is made from. */
export interface PublishedCard {
  id: string
  termId: string
  studentId: string
  publishedAt: Date | null
  totalScore: number | null
  average: number | null
  rank: number | null
  comment: string | null
}

/**
 * Freezes a published card that is not frozen yet, so it stops following live
 * grades: a card without a version gets its present state as version 1, and a
 * newest version without subject lines (made before lines were stored) gets
 * them. Older versions without lines are left alone, because their lines can
 * no longer be known. Returns true when it wrote something. Safe to run twice
 * and at the same moment.
 */
export async function ensurePublishedSnapshot(card: PublishedCard): Promise<boolean> {
  if (!card.publishedAt) return false
  const existing = await newestVersion(db, card.id)
  if (existing && parseVersionLines(existing.lines)) return false

  const lines = await buildSubjectLines(db, card.studentId, card.termId)
  if (existing) {
    const filled = await db.reportCardVersion.updateMany({
      where: { id: existing.id, lines: existing.lines },
      data: { lines: JSON.stringify(lines) },
    })
    return filled.count === 1
  }
  try {
    await snapshotVersion(db, card.id, 1, "First publication", {
      lines,
      totalScore: card.totalScore,
      average: card.average,
      rank: card.rank,
      comment: card.comment,
      publishedAt: card.publishedAt,
      // The date families read on the card is the day it was published, not
      // the day it happened to be opened.
      createdAt: card.publishedAt,
    })
    return true
  } catch (e) {
    // Someone else froze this card at the same moment.
    if ((e as { code?: string }).code === "P2002") return false
    throw e
  }
}
