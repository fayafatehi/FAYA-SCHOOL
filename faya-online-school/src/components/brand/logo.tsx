import Image from "next/image"

import { cn } from "@/lib/utils"

/**
 * FAYA logo files (public/brand/logo). They are finished artwork: size them,
 * never recolour or retype them. "on-dark" files go on teal and in dark mode.
 */
const LOCKUP = {
  en: { width: 103, height: 48, name: "FAYA" },
  ar: { width: 186, height: 48, name: "فايا" },
  bilingual: { width: 277, height: 48, name: "FAYA فايا" },
} as const

export type LogoVariant = keyof typeof LOCKUP

/** The A as a lit window, for headers that already show the school's name. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <Image
      unoptimized
      src="/brand/logo/mark-on-dark.svg"
      alt=""
      width={48}
      height={48}
      className={cn("size-8 shrink-0", className)}
    />
  )
}

/**
 * The logo with its name. `on="teal"` always uses the light-on-dark file;
 * `on="page"` follows the theme.
 */
export function BrandLogo({
  variant,
  on = "page",
  alt,
  className,
}: {
  variant: LogoVariant
  on?: "page" | "teal"
  alt?: string
  className?: string
}) {
  const { width, height, name } = LOCKUP[variant]
  const shared = { unoptimized: true, width, height, alt: alt ?? name }
  const size = cn("h-8 w-auto shrink-0", className)

  if (on === "teal") {
    return <Image {...shared} alt={shared.alt} src={`/brand/logo/lockup-${variant}-on-dark.svg`} className={size} />
  }
  return (
    <>
      <Image {...shared} alt={shared.alt} src={`/brand/logo/lockup-${variant}.svg`} className={cn(size, "dark:hidden")} />
      <Image
        {...shared}
        alt={shared.alt}
        src={`/brand/logo/lockup-${variant}-on-dark.svg`}
        className={cn(size, "hidden dark:block")}
      />
    </>
  )
}
