// Pure helpers for the automated reminders engine (P8-10): due-date windows,
// money formatting for message bodies and recipient counting. No DB access —
// everything here is deterministic and unit-testable.

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0)
}

/** Window from midnight today (or `from`) to midnight + daysAhead. */
export function dueWindow(daysAhead: number, from?: Date): { start: Date; end: Date } {
  const start = startOfDay(from ?? new Date())
  const end = new Date(start)
  end.setDate(end.getDate() + daysAhead)
  return { start, end }
}

/** Money for message bodies: thousands separators + " YER" suffix. */
export function formatMoney(v: number): string {
  return `${v.toLocaleString("en-US", { maximumFractionDigits: 2 })} YER`
}

/** ISO date (YYYY-MM-DD) for template variables like dueDate/examDate. */
export function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10)
}

export type ReminderTargetRow = {
  studentId: string
  parentId?: string | null
  contact?: string | null
}

/** Count reminder targets: unique students and rows with a usable contact. */
export function reminderTargets(rows: ReminderTargetRow[]): {
  uniqueStudents: number
  withContact: number
  withoutContact: number
} {
  const students = new Set<string>()
  let withContact = 0
  for (const row of rows) {
    students.add(row.studentId)
    if (row.contact && row.contact.trim()) withContact++
  }
  return {
    uniqueStudents: students.size,
    withContact,
    withoutContact: rows.length - withContact,
  }
}
