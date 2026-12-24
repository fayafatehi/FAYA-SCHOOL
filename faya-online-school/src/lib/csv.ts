// CSV serialization (no framework dependencies — unit-testable in isolation).

export function toCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const esc = (v: string | number | null | undefined) => {
    if (v === null || v === undefined) return ""
    // Excel and Sheets run text that starts with one of these as a formula, so
    // a name typed as "=HYPERLINK(...)" would act on the reader's computer. An
    // apostrophe keeps it as text. Real numbers, such as -50, stay numbers.
    const s = typeof v === "string" && /^[=+\-@\t\r\n]/.test(v) ? `'${v}` : String(v)
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const lines = [headers.map(esc).join(","), ...rows.map((r) => r.map(esc).join(","))]
  // BOM so Excel renders Arabic correctly
  return "\uFEFF" + lines.join("\r\n")
}
