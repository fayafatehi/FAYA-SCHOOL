// Liveness/readiness probe for load balancers, Docker healthchecks and
// Prometheus blackbox monitoring. Always returns 200 while the process is up;
// `?deep=1` additionally pings the database and reports its status in the body
// (deep failures still return 200 so orchestrators distinguish process vs DB).

import { NextResponse } from "next/server"
import { db } from "@/lib/prisma"

export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  const url = new URL(req.url)
  const deep = url.searchParams.get("deep") === "1"
  const payload: Record<string, unknown> = {
    ok: true,
    service: "faya-online-school",
    uptimeSec: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  }
  if (deep) {
    const t0 = Date.now()
    try {
      await db.$queryRaw`SELECT 1`
      payload.database = { ok: true, latencyMs: Date.now() - t0 }
    } catch (error) {
      payload.database = { ok: false, error: error instanceof Error ? error.message : "unknown" }
    }
  }
  return NextResponse.json(payload)
}
