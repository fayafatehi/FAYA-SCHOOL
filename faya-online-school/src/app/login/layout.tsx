// The root layout resolves the locale cookie, so client-only segments under it
// must opt out of shell prerendering (Next.js cacheComponents).

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children
}
