import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"

const SRC = path.resolve(__dirname, "../src")
const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((f) => /\.(tsx?|css)$/.test(f))

/** Sizes in px written as text-[11px], font-size: 11px, fontSize: 11 or fontSize="11px". */
function sizes(source: string): number[] {
  const px = [...source.matchAll(/(?:text-\[|font-size:\s*|fontSize[:=]\s*["'{]?)([\d.]+)(px|r?em)?/g)]
  return px.map((m) => Number(m[1]) * (m[2]?.endsWith("em") ? 16 : 1))
}

describe("text size", () => {
  it("is never set under 14px, the design system's smallest size", () => {
    const small = files.flatMap((f) => sizes(readFileSync(path.join(SRC, f), "utf8")).filter((n) => n < 14).map((n) => `${f}: ${n}px`))
    expect(small).toEqual([])
  })

  it("makes text-xs 14px", () => {
    expect(readFileSync(path.join(SRC, "app/globals.css"), "utf8")).toContain("--text-xs: 0.875rem;")
  })
})
