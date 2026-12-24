import { splitMissingFees } from "@/lib/finance-extras"

// Task 1: fee generation bills only the missing fees. The splitter must keep
// partially-covered students as targets (missing fees only) and skip only
// students already billed for every structure fee.

describe("splitMissingFees", () => {
  const structures = ["TUI", "TRA", "UNI"]
  const students = [{ studentId: "s1" }, { studentId: "s2" }, { studentId: "s3" }]

  it("targets everyone with nothing covered, missing fees in structure order", () => {
    const { targets, skippedStudentIds } = splitMissingFees(structures, students, new Map())
    expect(skippedStudentIds).toEqual([])
    expect(targets).toEqual([
      { studentId: "s1", missingFeeTypeIds: ["TUI", "TRA", "UNI"] },
      { studentId: "s2", missingFeeTypeIds: ["TUI", "TRA", "UNI"] },
      { studentId: "s3", missingFeeTypeIds: ["TUI", "TRA", "UNI"] },
    ])
  })

  it("bills a partially-covered student for the missing fees only", () => {
    const covered = new Map([["s1", new Set(["TUI"])]])
    const { targets, skippedStudentIds } = splitMissingFees(structures, students, covered)
    expect(skippedStudentIds).toEqual([])
    expect(targets).toEqual([
      { studentId: "s1", missingFeeTypeIds: ["TRA", "UNI"] },
      { studentId: "s2", missingFeeTypeIds: ["TUI", "TRA", "UNI"] },
      { studentId: "s3", missingFeeTypeIds: ["TUI", "TRA", "UNI"] },
    ])
  })

  it("skips only students covered for every structure fee", () => {
    const covered = new Map([
      ["s1", new Set(["TUI", "TRA", "UNI"])],
      ["s2", new Set(["TUI"])],
    ])
    const { targets, skippedStudentIds } = splitMissingFees(structures, students, covered)
    expect(skippedStudentIds).toEqual(["s1"])
    expect(targets).toEqual([
      { studentId: "s2", missingFeeTypeIds: ["TRA", "UNI"] },
      { studentId: "s3", missingFeeTypeIds: ["TUI", "TRA", "UNI"] },
    ])
  })

  it("keeps invoice fee types outside the structures irrelevant (the old any-of bug)", () => {
    // s2's invoice covers a fee type that is NOT in this grade's structures —
    // that must not skip them (the old code skipped on ANY overlap).
    const covered = new Map([["s2", new Set(["OLD"])], ["s1", new Set(["TUI", "TRA", "UNI"])]])
    const { targets, skippedStudentIds } = splitMissingFees(structures, students, covered)
    expect(skippedStudentIds).toEqual(["s1"])
    expect(targets).toEqual([
      { studentId: "s2", missingFeeTypeIds: ["TUI", "TRA", "UNI"] },
      { studentId: "s3", missingFeeTypeIds: ["TUI", "TRA", "UNI"] },
    ])
  })

  it("handles an empty structure list by skipping everyone", () => {
    const { targets, skippedStudentIds } = splitMissingFees([], students, new Map())
    expect(targets).toEqual([])
    expect(skippedStudentIds).toEqual(["s1", "s2", "s3"])
  })
})
