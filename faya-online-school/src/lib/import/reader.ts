// T3: ONE reader for the import screen. Decodes bytes (UTF-8 with and
// without BOM, UTF-16 with BOM, Windows-1256 when the bytes are not valid
// UTF-8 — what Excel on an Arabic Windows writes), finds the delimiter from
// the first line (comma, semicolon or tab), and parses CSV with quotes,
// embedded commas and line breaks, Windows and Unix line ends.

export const IMPORT_MAX_ROWS = 2000
export const IMPORT_MAX_BYTES = 2 * 1024 * 1024

export class ImportTooBigError extends Error {
  constructor(readonly kind: "rows" | "bytes", readonly limit: number) {
    super(kind === "rows" ? `More than ${limit} rows` : `Bigger than ${limit} bytes`)
  }
}

/** An Excel workbook or another file that is no text (a zip, an old .xls, a PDF). */
export class NotATextFileError extends Error {}

const BINARY_STARTS = [[0x50, 0x4b, 0x03, 0x04], [0xd0, 0xcf, 0x11, 0xe0], [0x25, 0x50, 0x44, 0x46]]

function decodeBytes(bytes: Uint8Array): string {
  // UTF-8 BOM.
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder("utf-8").decode(bytes.subarray(3))
  }
  // UTF-16 LE/BE BOM.
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes.subarray(2))
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(bytes.subarray(2))
  }
  // UTF-8 strict first; when it is not valid UTF-8, Windows-1256 (Arabic
  // Windows Excel writes that).
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder("windows-1256").decode(bytes)
  }
}

/** Finds the delimiter from the FIRST line (outside quotes). */
export function detectDelimiter(text: string): "," | ";" | "\t" {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? ""
  let inQuotes = false
  const counts = { ",": 0, ";": 0, "\t": 0 }
  for (const ch of firstLine) {
    if (ch === '"') inQuotes = !inQuotes
    else if (!inQuotes && ch in counts) counts[ch as keyof typeof counts]++
  }
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]
  return best && best[1] > 0 ? (best[0] as "," | ";" | "\t") : ","
}

/** Parses CSV text into rows (quotes, embedded commas and line breaks). */
export function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ""
  let inQuotes = false
  const src = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n")
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        cell += ch
      }
      continue
    }
    if (ch === '"') {
      inQuotes = true
      continue
    }
    if (ch === delimiter) {
      row.push(cell)
      cell = ""
      continue
    }
    if (ch === "\n") {
      row.push(cell)
      cell = ""
      rows.push(row)
      row = []
      continue
    }
    cell += ch
  }
  row.push(cell)
  rows.push(row)
  // Drop fully-empty trailing rows.
  return rows.filter((r) => r.some((c) => c.trim() !== ""))
}

export interface ParsedCsv {
  delimiter: string
  headers: string[]
  rows: string[][]
}

/** Reads bytes into rows: decode → size checks → delimiter → parse. */
export function readImportBytes(bytes: Uint8Array, maxRows = IMPORT_MAX_ROWS): ParsedCsv {
  if (bytes.byteLength > IMPORT_MAX_BYTES) {
    throw new ImportTooBigError("bytes", IMPORT_MAX_BYTES)
  }
  if (BINARY_STARTS.some((start) => start.every((b, i) => bytes[i] === b))) throw new NotATextFileError()
  const text = decodeBytes(bytes)
  const delimiter = detectDelimiter(text)
  const rows = parseDelimited(text, delimiter)
  // The header row is not counted against the row limit.
  if (rows.length - 1 > maxRows) {
    throw new ImportTooBigError("rows", maxRows)
  }
  const [headers, ...data] = rows
  return { delimiter, headers: headers ?? [], rows: data }
}

/** A pasted grid (cells separated by tabs, rows by newlines) as text. */
export function readImportText(text: string, maxRows = IMPORT_MAX_ROWS): ParsedCsv {
  return readImportBytes(new TextEncoder().encode(text), maxRows)
}
