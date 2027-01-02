import { NextResponse, type NextRequest } from "next/server"
import { jwtVerify } from "jose"
import { authSecretKey } from "@/lib/auth/secret"

const SESSION_COOKIE = "faya_session"

const PUBLIC_PATHS = ["/", "/login"]

export default async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl

  // U4: a hidden area's page redirects to /area-off before anything renders.
  // The area read is a tiny DB query, only for pages inside /admin or
  // /portal; the API paths are closed by guard() itself.
  if ((pathname.startsWith("/admin") || pathname.startsWith("/portal")) && !pathname.startsWith("/area-off")) {
    try {
      const { hiddenAreas, isAreaOff } = await import("@/lib/areas")
      const { PrismaClient } = await import("@prisma/client")
      const db = new PrismaClient()
      try {
        if (isAreaOff(pathname, "page", await hiddenAreas(db))) {
          const url = req.nextUrl.clone()
          url.pathname = "/area-off"
          return NextResponse.redirect(url)
        }
      } finally {
        await db.$disconnect()
      }
    } catch {
      // The area read failing never blocks a page.
    }
  }

  const token = req.cookies.get(SESSION_COOKIE)?.value

  let authed = false
  if (token) {
    try {
      const { payload } = await jwtVerify(token, authSecretKey())
      authed = payload.typ === "session"
    } catch {
      authed = false
    }
  }

  const isPublic = PUBLIC_PATHS.includes(pathname)
  const isProtected = pathname.startsWith("/admin") || pathname.startsWith("/portal")

  // Protected area: require session
  if (isProtected && !authed) {
    const loginUrl = new URL("/login", req.url)
    loginUrl.searchParams.set("next", pathname)
    return NextResponse.redirect(loginUrl)
  }

  // Already signed in -> skip the login page
  if (pathname === "/login" && authed) {
    return NextResponse.redirect(new URL("/admin", req.url))
  }

  const res = NextResponse.next()
  res.headers.set("X-Frame-Options", "DENY")
  res.headers.set("X-Content-Type-Options", "nosniff")
  res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin")
  res.headers.set("X-DNS-Prefetch-Control", "off")
  return res
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
}
