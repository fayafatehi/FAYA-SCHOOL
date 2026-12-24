"use client"

// global-error renders OUTSIDE the root layout, so context providers
// (LocaleProvider) are unavailable — useT() would return undefined and crash
// this screen on top of the original error (observed as "reading 'errors' of
// undefined" in the browser). Keep it self-contained with hardcoded bilingual
// copy; it must never throw.
export default function GlobalError() {
  return (
    <html lang="en" dir="ltr">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 12,
          padding: 24,
          textAlign: "center",
          fontFamily: "system-ui, sans-serif",
          background: "#fafafa",
          color: "#1f2937",
        }}
      >
        <h1 style={{ fontSize: 24, margin: 0 }}>Something went wrong · حدث خطأ غير متوقع</h1>
        <p style={{ margin: 0, fontSize: 14, color: "#6b7280", maxWidth: 420 }}>
          Please reload the page or return home. · يرجى إعادة تحميل الصفحة أو العودة إلى الرئيسية.
        </p>
        <div style={{ display: "flex", gap: 8 }}>
          {/* A plain link on purpose: the router may be what failed. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a
            href="/"
            style={{
              padding: "8px 16px",
              border: "1px solid #d1d5db",
              borderRadius: 8,
              fontSize: 14,
              textDecoration: "none",
              color: "#1f2937",
            }}
          >
            Home · الرئيسية
          </a>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              padding: "8px 16px",
              border: "1px solid #d1d5db",
              borderRadius: 8,
              fontSize: 14,
              background: "#fff",
              color: "#1f2937",
              cursor: "pointer",
            }}
          >
            Reload · إعادة التحميل
          </button>
        </div>
      </body>
    </html>
  )
}
