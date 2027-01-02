// Phase 9 RBAC deep tests: catalog integrity + role matrix invariants.
// Complements tests/rbac.test.ts (resolution semantics) with structural checks.
import { hasPermission, PERMISSION_CATEGORIES, PERMISSIONS, ROLE_PERMISSIONS } from "@/lib/rbac"

const rolePerms = (role: string): string[] => {
  const perms = ROLE_PERMISSIONS[role]
  return perms === "*" ? ["*"] : perms
}

describe("RBAC catalog integrity", () => {
  it("gives every permission a non-empty English and Arabic name", () => {
    for (const p of PERMISSIONS) {
      expect(p.name.trim()).not.toBe("")
      expect(p.nameAr.trim()).not.toBe("")
    }
  })

  it("keeps every permission category inside PERMISSION_CATEGORIES", () => {
    const categories = PERMISSION_CATEGORIES as readonly string[]
    for (const p of PERMISSIONS) {
      expect(categories).toContain(p.category)
    }
    // Every declared category actually hosts at least one permission.
    for (const c of categories) {
      expect(PERMISSIONS.some((p) => p.category === c)).toBe(true)
    }
  })

  it("keeps key format module:action", () => {
    for (const p of PERMISSIONS) {
      expect(p.key).toMatch(/^[a-z_]+:[a-z_]+$/)
    }
  })
})

describe("SUPER_ADMIN implicit wildcard", () => {
  it("is the only role mapped to *", () => {
    const wildcardRoles = Object.entries(ROLE_PERMISSIONS)
      .filter(([, perms]) => perms === "*")
      .map(([role]) => role)
    expect(wildcardRoles).toEqual(["SUPER_ADMIN"])
  })

  it("resolves any catalog permission through hasPermission", () => {
    for (const p of PERMISSIONS) {
      expect(hasPermission(rolePerms("SUPER_ADMIN"), p.key)).toBe(true)
    }
  })

  it("even resolves unknown keys (implicit everything)", () => {
    expect(hasPermission(rolePerms("SUPER_ADMIN"), "future:module")).toBe(true)
  })
})

describe("role matrix separation of duties", () => {
  it("TEACHER has no finance permissions", () => {
    const perms = rolePerms("TEACHER")
    expect(hasPermission(perms, "finance:manage")).toBe(false)
    expect(hasPermission(perms, "finance:read")).toBe(false)
    expect(hasPermission(perms, "finance:export")).toBe(false)
  })

  it("STUDENT cannot read student records or manage anything", () => {
    const perms = rolePerms("STUDENT")
    expect(hasPermission(perms, "students:read")).toBe(false)
    expect(hasPermission(perms, "students:update")).toBe(false)
    expect(hasPermission(perms, "grades:manage")).toBe(false)
  })

  it("live:manage is granted to SCHOOL_ADMIN, PRINCIPAL, VICE_PRINCIPAL, ACADEMIC_MANAGER and TEACHER", () => {
    const granted = Object.entries(ROLE_PERMISSIONS)
      .filter(([, perms]) => perms !== "*" && (perms as string[]).includes("live:manage"))
      .map(([role]) => role)
      .sort()
    // U5: the vice principal is the principal's deputy — same live classes.
    expect(granted).toEqual(["ACADEMIC_MANAGER", "PRINCIPAL", "SCHOOL_ADMIN", "TEACHER", "VICE_PRINCIPAL"])
  })

  it("PARENT and STUDENT lack live:manage", () => {
    expect(hasPermission(rolePerms("PARENT"), "live:manage")).toBe(false)
    expect(hasPermission(rolePerms("STUDENT"), "live:manage")).toBe(false)
  })

  it("every role baseline is a non-empty list", () => {
    for (const [role, perms] of Object.entries(ROLE_PERMISSIONS)) {
      if (perms === "*") continue
      expect(perms.length).toBeGreaterThan(0)
      expect((perms as string[]).length).toBe((perms as string[]).filter((k) => k.length > 0).length)
      expect(role.length).toBeGreaterThan(0)
    }
  })

  it("read-only roles never hold users:delete or roles:manage", () => {
    for (const role of ["STUDENT", "PARENT", "LIBRARIAN", "ACCOUNTANT", "HR_MANAGER"]) {
      const perms = rolePerms(role)
      expect(hasPermission(perms, "users:delete")).toBe(false)
      expect(hasPermission(perms, "roles:manage")).toBe(false)
    }
  })
})
