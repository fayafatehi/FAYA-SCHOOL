import { z } from "zod"

import { db } from "@/lib/prisma"
import { getFreshSession } from "@/lib/auth/fresh-session"
import { fail, ok, handle } from "@/lib/api"

const schema = z.object({ ids: z.array(z.string()).min(1).max(100) })

export async function POST(req: Request) {
  return handle(async () => {
    const session = await getFreshSession()
    if (!session) return fail("UNAUTHENTICATED", "Authentication required", 401)

    const { ids } = schema.parse(await req.json())

    await db.notification.updateMany({
      where: { id: { in: ids }, userId: session.sub, readAt: null },
      data: { readAt: new Date() },
    })

    return ok({ updated: ids.length })
  })
}
