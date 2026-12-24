/**
 * React hooks must run in the same order on every render. A screen that returns
 * early above a hook crashes as soon as that branch is taken, as the student
 * exam screen did when an exam was opened. This runs React's own lint rule over
 * every screen, so `npm test` catches it too.
 */
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { Linter } from "eslint"
import * as parser from "@typescript-eslint/parser"
import reactHooks from "eslint-plugin-react-hooks"

const ROOT = path.resolve(__dirname, "../src")

function screens(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return screens(full)
    return entry.name.endsWith(".tsx") ? [full] : []
  })
}

function brokenHookOrder(code: string): string[] {
  const messages = new Linter().verify(
    code,
    {
      files: ["**/*.tsx"],
      languageOptions: { parser: parser as Linter.Parser, parserOptions: { ecmaFeatures: { jsx: true } } },
      linterOptions: { reportUnusedDisableDirectives: "off" },
      plugins: { "react-hooks": reactHooks as unknown as { rules: Record<string, never> } },
      rules: { "react-hooks/rules-of-hooks": "error" },
    },
    "screen.tsx"
  )
  return messages.filter((m) => m.fatal || m.ruleId === "react-hooks/rules-of-hooks").map((m) => `line ${m.line}: ${m.message}`)
}

describe("hook order", () => {
  it("notices an early return above a hook", () => {
    const code = `
      export function Screen({ open }: { open: boolean }) {
        if (open) return <p>open</p>
        const label = useMemo(() => "closed", [])
        return <p>{label}</p>
      }`
    expect(brokenHookOrder(code)).toHaveLength(1)
  })

  it("is stable in every screen", () => {
    const files = screens(ROOT)
    expect(files.length).toBeGreaterThan(80)
    const broken = files.flatMap((file) => brokenHookOrder(readFileSync(file, "utf8")).map((m) => `${path.relative(ROOT, file)} ${m}`))
    expect(broken).toEqual([])
  })
})
