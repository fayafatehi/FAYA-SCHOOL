// CSV serialization (no framework dependencies — unit-testable in isolation).

export function toCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const esc = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? "" : String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const lines = [headers.map(esc).join(","), ...rows.map((r) => r.map(esc).join(","))]
  // BOM so Excel renders Arabic correctly
  return "\uFEFF" + lines.join("\r\n")
}
