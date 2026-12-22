import { hasPermission, hasAnyPermission, ROLE_PERMISSIONS, PERMISSIONS } from "@/lib/rbac"

describe("RBAC permission resolution", () => {
  it("grants wildcard to super admin", () => {
    expect(hasPermission(["*"], "students:delete")).toBe(true)
    expect(hasPermission(["*"], "roles:manage")).toBe(true)
  })

  it("matches exact keys", () => {
    expect(hasPermission(["students:create"], "students:create")).toBe(true)
    expect(hasPermission(["students:create"], "students:delete")).toBe(false)
  })

  it("supports module wildcards", () => {
    expect(hasPermission(["students:*"], "students:export")).toBe(true)
    expect(hasPermission(["students:*"], "staff:read")).toBe(false)
  })

  it("denies empty permission sets", () => {
    expect(hasPermission([], "dashboard:read")).toBe(false)
  })

  it("evaluates hasAnyPermission correctly", () => {
    expect(hasAnyPermission(["reports:read"], ["users:read", "reports:read"])).toBe(true)
    expect(hasAnyPermission(["reports:read"], ["users:read", "roles:manage"])).toBe(false)
  })

  it("role baseline matrices only reference catalog keys", () => {
    for (const perms of Object.values(ROLE_PERMISSIONS)) {
      if (perms === "*") continue
      for (const key of perms) {
        expect(PERMISSIONS.some((p) => p.key === key)).toBe(true)
      }
    }
  })

  it("every non-wildcard role has dashboard access", () => {
    for (const [role, perms] of Object.entries(ROLE_PERMISSIONS)) {
      if (role === "SUPER_ADMIN") continue
      expect(perms).toContain("dashboard:read")
    }
  })

  it("catalog keys are unique", () => {
    const keys = PERMISSIONS.map((p) => p.key)
    expect(new Set(keys).size).toBe(keys.length)
  })
})
