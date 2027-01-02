// T1: sequential numbers that survive a school's own numbers. "How many
// there are, plus 1" broke for good the moment a school entered its own
// number ahead of the count (FAYA-STU-0007 for the sixth student): every
// later "new student" collided with the unique column and answered 409 for
// ever. The next number is instead the HIGHEST existing number of that
// prefix plus one, compared as a NUMBER (9999, then 10000), whatever the
// padding. Callers still run it through nextReference so two people clicking
// at the same moment rerun with fresh data.
import { Prisma } from "@prisma/client"

import { db } from "@/lib/prisma"

type Client = Prisma.TransactionClient | typeof db

/** The numeric tail of a numbered string: FAYA-STU-0041 → 41, FAYA-STU-10000 → 10000. */
export function numberTail(no: string, prefix: string): number | null {
  if (!no.startsWith(prefix)) return null
  const tail = no.slice(prefix.length)
  if (!/^\d+$/.test(tail)) return null
  return parseInt(tail, 10)
}

/**
 * Reads every existing number of one prefix and answers the next one, with
 * the old padding kept.
 */
async function nextOf(client: Client, model: "student" | "employee" | "admissionApplication", column: "studentNo" | "employeeNo" | "applicationNo", prefix: string): Promise<string> {
  const rows = (await (client as unknown as Record<string, { findMany: (args: { select: Record<string, boolean> }) => Promise<Record<string, string | null>[]> }>)[model].findMany({
    select: { [column]: true },
  })) as Record<string, string | null>[]
  let highest = 0
  // A new school starts at 0001, as before.
  let width = 4
  for (const row of rows) {
    const value = row[column]
    if (!value) continue
    const tail = numberTail(value, prefix)
    if (tail !== null && tail > highest) {
      highest = tail
      width = Math.max(width, value.slice(prefix.length).length)
    }
  }
  return `${prefix}${String(highest + 1).padStart(width, "0")}`
}

/** The next student number, FAYA-STU-#### (highest existing + 1). */
export function nextStudentNo(client: Client): Promise<string> {
  return nextOf(client, "student", "studentNo", "FAYA-STU-")
}

/** The next employee number, FAYA-EMP-#### (highest existing + 1). */
export function nextEmployeeNo(client: Client): Promise<string> {
  return nextOf(client, "employee", "employeeNo", "FAYA-EMP-")
}

/** The next application number, FAYA-ADM-#### (highest existing + 1). */
export function nextApplicationNo(client: Client): Promise<string> {
  return nextOf(client, "admissionApplication", "applicationNo", "FAYA-ADM-")
}

/**
 * The numbers for many new records at once (the import): the highest number
 * is read once, and the school's own numbers in the same file are never given
 * to somebody else.
 */
export async function numberSeries(client: Client, kind: "student" | "employee", own: (string | null)[]): Promise<() => string> {
  const prefix = kind === "student" ? "FAYA-STU-" : "FAYA-EMP-"
  const first = await (kind === "student" ? nextStudentNo(client) : nextEmployeeNo(client))
  const width = first.length - prefix.length
  const tails = own.map((no) => (no ? numberTail(no, prefix) : null)).filter((n): n is number => n !== null)
  let next = Math.max(numberTail(first, prefix)!, ...tails.map((n) => n + 1))
  return () => `${prefix}${String(next++).padStart(width, "0")}`
}
