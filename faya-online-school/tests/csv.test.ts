// CSV serialization (P9-01): quoting, escaping, BOM for Arabic Excel output.
import { toCsv } from "@/lib/csv"

describe("toCsv", () => {
  it("serializes headers and rows with CRLF", () => {
    const csv = toCsv(["a", "b"], [["1", "2"], ["3", "4"]])
    expect(csv.charCodeAt(0)).toBe(0xfeff) // BOM
    expect(csv.slice(1)).toBe("a,b\r\n1,2\r\n3,4")
  })

  it("quotes values containing commas, quotes or newlines", () => {
    const csv = toCsv(["h"], [['has,comma'], ['has"quote'], ["has\nnewline"]])
    expect(csv.slice(1)).toBe('h\r\n"has,comma"\r\n"has""quote"\r\n"has\nnewline"')
  })

  it("maps null/undefined to empty cells and numbers to strings", () => {
    const csv = toCsv(["a", "b", "c"], [[null, undefined, 42]])
    expect(csv.slice(1)).toBe("a,b,c\r\n,,42")
  })
})
