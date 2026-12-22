// Phase 7 transportation helper tests: stop-list parsing and route utilization.
import { parseStops, routeUtilization } from "@/lib/transport"

describe("parseStops", () => {
  it("parses a valid stops JSON array", () => {
    expect(parseStops(JSON.stringify(["Gate A", "Main Street"]))).toEqual(["Gate A", "Main Street"])
  })

  it("returns an empty array for null", () => {
    expect(parseStops(null)).toEqual([])
  })

  it("returns an empty array for invalid JSON", () => {
    expect(parseStops("not-json")).toEqual([])
    expect(parseStops("{")).toEqual([])
  })

  it("returns an empty array for non-array JSON", () => {
    expect(parseStops(JSON.stringify({ stop: "Gate A" }))).toEqual([])
    expect(parseStops(JSON.stringify("Gate A"))).toEqual([])
    expect(parseStops(JSON.stringify(42))).toEqual([])
  })

  it("stringifies non-string items and drops empty entries", () => {
    expect(parseStops(JSON.stringify(["Gate A", "", "   ", 7, null]))).toEqual(["Gate A", "7", "null"])
  })
})

describe("routeUtilization", () => {
  it("returns 0 when capacity is zero", () => {
    expect(routeUtilization({ capacity: 0, assigned: 5 })).toBe(0)
  })

  it("computes the percentage for partial loads", () => {
    expect(routeUtilization({ capacity: 30, assigned: 15 })).toBe(50)
    expect(routeUtilization({ capacity: 30, assigned: 10 })).toBeCloseTo(33.3, 5)
  })

  it("reaches 100 percent when full", () => {
    expect(routeUtilization({ capacity: 30, assigned: 30 })).toBe(100)
  })

  it("exceeds 100 percent when overbooked", () => {
    expect(routeUtilization({ capacity: 30, assigned: 36 })).toBe(120)
  })

  it("rounds to one decimal", () => {
    expect(routeUtilization({ capacity: 3, assigned: 1 })).toBeCloseTo(33.3, 5)
    expect(routeUtilization({ capacity: 6, assigned: 1 })).toBeCloseTo(16.7, 5)
    expect(routeUtilization({ capacity: 8, assigned: 1 })).toBe(12.5)
  })
})
