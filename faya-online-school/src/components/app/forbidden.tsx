"use client"

import Link from "next/link"
import { ShieldAlert } from "lucide-react"

import { Button } from "@/components/ui/button"
import { useT } from "@/components/app/locale-provider"

export function ForbiddenScreen() {
  const t = useT()
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      <div className="bg-destructive/10 text-destructive flex size-16 items-center justify-center rounded-2xl">
        <ShieldAlert className="size-8" />
      </div>
      <h1 className="font-display text-2xl font-bold">{t.errors.forbiddenTitle}</h1>
      <p className="text-muted-foreground max-w-md text-sm">{t.errors.forbiddenBody}</p>
      <Button asChild variant="outline">
        <Link href="/">{t.errors.goHome}</Link>
      </Button>
    </div>
  )
}
