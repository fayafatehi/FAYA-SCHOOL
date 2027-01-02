/**
 * Phase 5 audit fixes: role-set consolidation (F22), rbac-derived
 * permission-request deciders (F14) and the invoice status map (F6).
 */
import {
  PORTAL_ADMIN_ROLES,
  PERMISSION_REQUEST_DECIDER_ROLES,
  hasPortalAdminRole,
} from "@/lib/portal"
import { hasPermission, ROLE_PERMISSIONS } from "@/lib/rbac"
import { invoiceStatusInfo, examTypeLabel } from "@/components/app/portal/parent-shared"
import en from "@/lib/i18n/dictionaries/en"

describe("PORTAL_ADMIN_ROLES (F22)", () => {
  it("is the canonical four-role admin family", () => {
    // U5: the vice principal and the exam officer join the admin family.
    expect([...PORTAL_ADMIN_ROLES]).toEqual(["SUPER_ADMIN", "SCHOOL_ADMIN", "PRINCIPAL", "VICE_PRINCIPAL", "ACADEMIC_MANAGER", "EXAM_OFFICER"])
  })

  it("admits exactly those roles", () => {
    expect(hasPortalAdminRole(["SUPER_ADMIN"])).toBe(true)
    expect(hasPortalAdminRole(["SCHOOL_ADMIN", "PARENT"])).toBe(true)
    expect(hasPortalAdminRole(["PRINCIPAL"])).toBe(true)
    expect(hasPortalAdminRole(["ACADEMIC_MANAGER"])).toBe(true)
  })

  it("rejects staff roles outside the admin family", () => {
    expect(hasPortalAdminRole(["HR_MANAGER"])).toBe(false)
    expect(hasPortalAdminRole(["ACCOUNTANT"])).toBe(false)
    expect(hasPortalAdminRole(["ADMISSION_OFFICER"])).toBe(false)
    expect(hasPortalAdminRole(["TEACHER", "LIBRARIAN"])).toBe(false)
    expect(hasPortalAdminRole([])).toBe(false)
  })
})

describe("PERMISSION_REQUEST_DECIDER_ROLES (F14)", () => {
  it("contains exactly the rbac.ts holders of students:update", () => {
    const derived = Object.entries(ROLE_PERMISSIONS)
      .filter(([, perms]) => hasPermission(perms === "*" ? ["*"] : perms, "students:update"))
      .map(([role]) => role)
    expect(PERMISSION_REQUEST_DECIDER_ROLES).toEqual(derived)
    expect(PERMISSION_REQUEST_DECIDER_ROLES).toContain("SUPER_ADMIN")
    expect(PERMISSION_REQUEST_DECIDER_ROLES).toContain("SCHOOL_ADMIN")
    expect(PERMISSION_REQUEST_DECIDER_ROLES).toContain("ADMISSION_OFFICER")
  })

  it("excludes roles without students:update (rbac surprise: PRINCIPAL/ACADEMIC_MANAGER/HR_MANAGER)", () => {
    expect(PERMISSION_REQUEST_DECIDER_ROLES).not.toContain("PRINCIPAL")
    expect(PERMISSION_REQUEST_DECIDER_ROLES).not.toContain("ACADEMIC_MANAGER")
    expect(PERMISSION_REQUEST_DECIDER_ROLES).not.toContain("HR_MANAGER")
    expect(PERMISSION_REQUEST_DECIDER_ROLES).not.toContain("TEACHER")
    expect(PERMISSION_REQUEST_DECIDER_ROLES).not.toContain("PARENT")
  })
})

describe("invoiceStatusInfo map (F6)", () => {
  it("maps every real invoice status to a dictionary label", () => {
    expect(invoiceStatusInfo(en, "ISSUED").label).toBe(en.feesPortal.statusIssued)
    expect(invoiceStatusInfo(en, "PARTIALLY_PAID").label).toBe(en.feesPortal.statusPartiallyPaid)
    expect(invoiceStatusInfo(en, "PAID").label).toBe(en.feesPortal.statusPaid)
    expect(invoiceStatusInfo(en, "OVERDUE").label).toBe(en.feesPortal.statusOverdue)
    expect(invoiceStatusInfo(en, "CANCELLED").label).toBe(en.feesPortal.statusCancelled)
    expect(invoiceStatusInfo(en, "DRAFT").label).toBe(en.feesPortal.statusUnpaid)
  })

  it("never leaks a raw enum and falls back to Unpaid for unknown values", () => {
    expect(invoiceStatusInfo(en, "DRAFT").label).not.toBe("DRAFT")
    expect(invoiceStatusInfo(en, "SOMETHING_ELSE").label).toBe(en.feesPortal.statusUnpaid)
    expect(invoiceStatusInfo(en, null).label).toBe(en.feesPortal.statusUnpaid)
  })

  it("uses a muted variant for DRAFT", () => {
    expect(invoiceStatusInfo(en, "DRAFT").variant).toBe("secondary")
  })
})

describe("examTypeLabel (F20)", () => {
  it("maps known exam types and keeps unknown ones readable", () => {
    expect(examTypeLabel(en, "QUIZ")).toBe(en.grades.quiz)
    expect(examTypeLabel(en, "TEST")).toBe(en.grades.test)
    expect(examTypeLabel(en, "FINAL")).toBe("FINAL")
  })
})
