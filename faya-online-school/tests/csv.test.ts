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

  it.each(["=1+1", "+967771234567", "-5", "@SUM(A1)", "\ttab"])("keeps %j as text, not a formula", (value) => {
    expect(toCsv(["h"], [[value]]).slice(1)).toBe(`h\r\n'${value}`)
  })

  it("covers formulas that also need quotes, line breaks and headers", () => {
    expect(toCsv(["=h"], [['=HYPERLINK("http://x","y")'], ["\r=1"], ["\n=1"]]).slice(1)).toBe(
      `'=h\r\n"'=HYPERLINK(""http://x"",""y"")"\r\n"'\r=1"\r\n"'\n=1"`,
    )
  })

  it("quotes a lone carriage return, so it can't start a new row", () => {
    expect(toCsv(["h"], [["a\r=1+1"]]).slice(1)).toBe('h\r\n"a\r=1+1"')
  })

  it("leaves real numbers and ordinary text alone", () => {
    expect(toCsv(["a", "b", "c", "d"], [[-50, 0, "a-b=c@d", "فايا"]]).slice(1)).toBe("a,b,c,d\r\n-50,0,a-b=c@d,فايا")
  })
})
