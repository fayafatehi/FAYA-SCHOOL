"use client"

import Link from "next/link"
import { HeartHandshake } from "lucide-react"

import { useT } from "@/components/app/locale-provider"

/**
 * K1: the one-tap path to the concern report form, mounted on the start
 * page of the student, parent and teacher portals. Signed-in only is
 * enforced by the form page itself (it sends visitors to sign-in first).
 */
export function ConcernsLink() {
  const t = useT()
  return (
    <Link
      href="/safety/report"
      className="text-primary flex items-center gap-1.5 rounded-md border px-3 py-2 text-sm font-medium hover:bg-accent"
      data-testid="concerns-link"
    >
      <HeartHandshake className="size-4" />
      {t.concerns.formTitle}
    </Link>
  )
}
