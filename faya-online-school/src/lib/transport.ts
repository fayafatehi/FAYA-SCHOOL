// Pure transportation helpers (Phase 7: vehicles, routes, assignments).
// Side-effect free so they can be unit-tested directly (tests/transport.test.ts)
// and reused by API routes and client components.

/** Route rows store stops as a JSON array string of stop names. */
export function parseStops(raw: string | null): string[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.map((s) => String(s)).filter((s) => s.trim().length > 0)
  } catch {
    return []
  }
}

/** Occupancy of a route as a percentage (0-100, one decimal). */
export function routeUtilization(route: { capacity: number; assigned: number }): number {
  if (route.capacity <= 0) return 0
  const pct = (route.assigned / route.capacity) * 100
  return Math.round(pct * 10) / 10
}
