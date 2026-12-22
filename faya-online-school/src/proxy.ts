import { NextResponse, type NextRequest } from "next/server"
import { jwtVerify } from "jose"

const SESSION_COOKIE = "faya_session"

const PUBLIC_PATHS = ["/", "/login"]

function secretKey(): Uint8Array {
  const secret = process.env.AUTH_SECRET
  if (!secret || secret.length < 32) return new TextEncoder().encode("insecure-fallback-secret-do-not-use-in-prod!")
  return new TextEncoder().encode(secret)
}

export default async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl
  const token = req.cookies.get(SESSION_COOKIE)?.value

  let authed = false
  if (token) {
    try {
      const { payload } = await jwtVerify(token, secretKey())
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
