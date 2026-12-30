import { z } from "zod"

import { guard, isGuardFailure, fail, handle } from "@/lib/api"

const updateSchema = z.object({
  permissionKeys: z.array(z.string()).min(0),
})

export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "roles:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params
    void id
    const body = updateSchema.parse(await req.json())
    void body

    // S4: role permissions are read from src/lib/rbac.ts, not from the
    // database — the Roles screen saved changes that did nothing. Editing is
    // refused outright instead of pretending to save.
    return fail(
      "READ_ONLY",
      "Role permissions come from the code (rbac.ts) and cannot be edited here. Ask the platform team to change the code.",
      409
    )
  })
}
