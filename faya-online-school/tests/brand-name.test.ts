import { readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"

import ar from "@/lib/i18n/dictionaries/ar"

// The school's Arabic name is written with a final alef. The older spelling is
// built from code points so this file does not contain it either.
const NAME = "\u0641\u0627\u064a\u0627"
const OLD_SPELLING = "\u0641\u0627\u064a\u0629"

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry)
    if (statSync(full).isDirectory()) return files(full)
    return /\.(ts|tsx|mjs|js|css|md)$/.test(entry) ? [full] : []
  })
}

describe("Arabic school name", () => {
  it("is used in the app title", () => {
    expect(ar.common.appName).toContain(NAME)
  })

  it.each(["src", "prisma", "e2e"])("the old spelling is gone from %s", (dir) => {
    const root = path.resolve(__dirname, "..", dir)
    expect(files(root).filter((f) => readFileSync(f, "utf8").includes(OLD_SPELLING))).toEqual([])
  })
})
