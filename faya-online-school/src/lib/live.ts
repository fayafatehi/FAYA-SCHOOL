// Live sessions (P8-05) and calendar subscription feed (P8-09) pure helpers.
// Kept free of Prisma / React imports so both API routes and Jest tests can use it.

export const SESSION_PROVIDERS = ["ZOOM", "TEAMS", "MEET", "JITSI", "OTHER"] as const
export type SessionProvider = (typeof SESSION_PROVIDERS)[number]

export const SESSION_STATUSES = ["SCHEDULED", "LIVE", "ENDED", "CANCELLED"] as const
export type SessionStatus = (typeof SESSION_STATUSES)[number]

/** Public Jitsi room URL derived from a seed (e.g. the session title). */
export function jitsiRoomUrl(seed: string): string {
  const slug = seed
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30)
    .replace(/-+$/g, "")
  return `https://meet.jit.si/faya-${slug}`
}

/** RFC 5545 TEXT escaping: backslash, semicolon, comma, newline. */
export function icsEscape(v: string): string {
  return v
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n")
}

/** UTC iCalendar date-time: YYYYMMDDTHHMMSSZ. */
export function icsDateTime(d: Date): string {
  return `${d.toISOString().replace(/[-:]/g, "").split(".")[0]}Z`
}

export interface IcsEventInput {
  title: string
  description?: string | null
  location?: string | null
  start: Date
  end: Date
}

/** Builds a complete VCALENDAR document (CRLF line endings per RFC 5545). */
export function buildIcsFeed(items: IcsEventInput[], calName: string): string {
  const now = icsDateTime(new Date())
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//FAYA School//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsEscape(calName)}`,
  ]
  items.forEach((item, index) => {
    lines.push(
      "BEGIN:VEVENT",
      // Deterministic per (index, start) so successive exports keep stable ids.
      `UID:faya-${index}-${item.start.toISOString()}@faya.school`,
      `DTSTAMP:${now}`,
      `DTSTART:${icsDateTime(item.start)}`,
      `DTEND:${icsDateTime(item.end)}`,
      `SUMMARY:${icsEscape(item.title)}`,
    )
    if (item.description) lines.push(`DESCRIPTION:${icsEscape(item.description)}`)
    if (item.location) lines.push(`LOCATION:${icsEscape(item.location)}`)
    lines.push("END:VEVENT")
  })
  lines.push("END:VCALENDAR")
  return lines.join("\r\n") + "\r\n"
}
