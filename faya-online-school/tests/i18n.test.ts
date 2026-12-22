import en from "@/lib/i18n/dictionaries/en"
import ar from "@/lib/i18n/dictionaries/ar"

function flatten(obj: Record<string, unknown>, prefix = ""): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    typeof v === "object" && v !== null ? flatten(v as Record<string, unknown>, `${prefix}${k}.`) : [`${prefix}${k}`]
  )
}

describe("i18n dictionaries", () => {
  const enKeys = flatten(en).sort()
  const arKeys = flatten(ar).sort()

  it("Arabic and English dictionaries have identical key sets", () => {
    expect(arKeys).toEqual(enKeys)
  })

  it("has no empty Arabic translations", () => {
    const empties = flatten(ar).filter((k) => {
      const parts = k.split(".")
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let node: any = ar
      for (const part of parts) node = node[part]
      return String(node).trim() === ""
    })
    expect(empties).toEqual([])
  })

  it("core sections exist", () => {
    expect(Object.keys(en)).toEqual(
      expect.arrayContaining([
        "common", "auth", "nav", "dashboard", "students", "staff", "academics",
        "attendance", "finance", "announcements", "users", "roles", "reports",
        "settings", "audit", "portal", "public", "errors",
      ])
    )
  })
})
