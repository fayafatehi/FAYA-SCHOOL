// Phase 8 live sessions & calendar feed tests: RFC 5545 escaping, UTC date formatting and the VCALENDAR document structure.
import { buildIcsFeed, icsDateTime, icsEscape } from "@/lib/live"

describe("icsEscape", () => {
  it("escapes backslash first, then semicolon, comma and newlines", () => {
    expect(icsEscape("a;b,c\\d")).toBe("a\\;b\\,c\\\\d")
  })

  it("converts LF and CRLF newlines to literal \\n", () => {
    expect(icsEscape("line1\nline2")).toBe("line1\\nline2")
    expect(icsEscape("line1\r\nline2")).toBe("line1\\nline2")
  })

  it("leaves plain text untouched", () => {
    expect(icsEscape("Physics lesson")).toBe("Physics lesson")
  })
})

describe("icsDateTime", () => {
  it("formats a date as UTC YYYYMMDDTHHMMSSZ", () => {
    expect(icsDateTime(new Date("2026-03-08T09:30:00.000Z"))).toBe("20260308T093000Z")
    expect(icsDateTime(new Date("2026-12-31T23:59:59.999Z"))).toBe("20261231T235959Z")
  })
})

describe("buildIcsFeed", () => {
  const start = new Date("2026-03-08T09:30:00.000Z")
  const end = new Date("2026-03-08T10:15:00.000Z")

  const items = [
    { title: "Math; live", description: "https://meet.jit.si/faya-math", location: "JITSI", start, end },
    { title: "Plain", start, end },
  ]

  const ics = buildIcsFeed(items, "FAYA; School Calendar")

  it("opens and closes a VCALENDAR with PRODID and calendar name", () => {
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true)
    expect(ics).toContain("PRODID:-//FAYA School//EN")
    expect(ics).toContain("X-WR-CALNAME:FAYA\\; School Calendar")
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true)
  })

  it("emits one VEVENT per item with UTC DTSTART/DTEND", () => {
    expect(ics.match(/BEGIN:VEVENT/g)?.length).toBe(2)
    expect(ics).toContain("DTSTART:20260308T093000Z")
    expect(ics).toContain("DTEND:20260308T101500Z")
    expect(ics).toContain("SUMMARY:Math\\; live")
    expect(ics).toContain("DESCRIPTION:https://meet.jit.si/faya-math")
    expect(ics).toContain("LOCATION:JITSI")
    expect(ics).toContain("SUMMARY:Plain")
    // The second event carries no description/location.
    const secondEvent = ics.split("BEGIN:VEVENT")[2]
    expect(secondEvent).not.toContain("DESCRIPTION")
    expect(secondEvent).not.toContain("LOCATION")
    expect(ics).toContain("DTSTAMP:20")
  })

  it("uses deterministic UIDs built from index and start", () => {
    expect(ics).toContain("UID:faya-0-2026-03-08T09:30:00.000Z@faya.school")
    expect(ics).toContain("UID:faya-1-2026-03-08T09:30:00.000Z@faya.school")
    // DTSTAMP is the time of the export, so leave it out of the comparison.
    const withoutStamp = (feed: string) => feed.replace(/DTSTAMP:\d+T\d+Z/g, "DTSTAMP")
    expect(withoutStamp(buildIcsFeed(items, "FAYA; School Calendar"))).toBe(withoutStamp(ics))
  })

  it("joins lines with CRLF and ends with a trailing CRLF", () => {
    expect(ics).not.toMatch(/[^\r]\n/)
    expect(ics.endsWith("\r\n")).toBe(true)
  })
})
