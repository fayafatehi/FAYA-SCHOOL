// Live sessions (P8-05) and calendar subscription feed (P8-09) pure helpers.
// Kept free of Prisma / React imports so both API routes and Jest tests can use it.

export const SESSION_PROVIDERS = ["ZOOM", "TEAMS", "MEET", "JITSI", "OTHER"] as const
export type SessionProvider = (typeof SESSION_PROVIDERS)[number]

export const SESSION_STATUSES = ["SCHEDULED", "LIVE", "ENDED", "CANCELLED"] as const
export type SessionStatus = (typeof SESSION_STATUSES)[number]

const PUBLIC_JITSI = "https://meet.jit.si/"
const ROOM_LETTERS = "abcdefghijklmnopqrstuvwxyz234567"
const ROOM_LENGTH = 32

/**
 * A new room on the public Jitsi service. Anyone who knows a room's name can
 * enter it, so the name is random and says nothing about the class. Safe to
 * use in the browser too.
 */
export function newJitsiRoomUrl(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(ROOM_LENGTH))
  return `${PUBLIC_JITSI}faya-${Array.from(bytes, (b) => ROOM_LETTERS[b % 32]).join("")}`
}

/** A public Jitsi room whose name was typed or made from a title. */
export function isGuessableRoom(joinUrl: string): boolean {
  let url: URL
  try {
    url = new URL(joinUrl)
  } catch {
    return false
  }
  return url.hostname.toLowerCase() === "meet.jit.si" && !new RegExp(`^/faya-[a-z2-7]{${ROOM_LENGTH}}$`).test(url.pathname)
}

/**
 * The link to save for a class: the given one, unless it is a guessable public
 * room or a Jitsi class has none, which get a new random room. Null when
 * another provider has no link.
 */
export function safeJoinUrl(provider: string, given: string | null | undefined): string | null {
  if (given && !isGuessableRoom(given)) return given
  return provider === "JITSI" || given ? newJitsiRoomUrl() : null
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
