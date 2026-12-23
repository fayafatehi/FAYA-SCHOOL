// Catch-all for unknown /api/v1/* paths. Keeps the uniform REST envelope
// ({ ok:false, error:{code,message} }) on 404s too — without this route the
// framework returned HTML for unknown API paths (the one documented contract
// deviation, now closed). Concrete routes always take precedence over the
// catch-all, so existing endpoints are unaffected.
import { fail } from "@/lib/api"

export async function GET() {
  return fail("NOT_FOUND", "Unknown API path", 404)
}

export const POST = GET
export const PUT = GET
export const PATCH = GET
export const DELETE = GET
