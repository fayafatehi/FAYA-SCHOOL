"use client"

import { Printer } from "lucide-react"

/** Triggers the browser print dialog (print-to-PDF for report cards). */
export function PrintButton({ label }: { label: string }) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="inline-flex items-center gap-2 rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 print:hidden"
    >
      <Printer className="h-4 w-4" />
      {label}
    </button>
  )
}
