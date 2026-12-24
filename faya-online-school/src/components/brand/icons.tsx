import type { SVGProps } from "react"

/** The FAYA icon set: 24px grid, 1.75 stroke, round ends, no fill. */
const PATHS = {
  alerts: "M6 16V10a6 6 0 0112 0v6l2 2H4zM10 21h4",
  attendance: "M4 4h16v16H4zM8 12l3 3 5-6",
  "audio-only": "M4 14v-2a8 8 0 0116 0v2M4 13h3v7H4zM17 13h3v7h-3z",
  calendar: "M4 5h16v16H4zM4 10h16M8 3v4M16 3v4",
  check: "M4 13l5 5L20 6",
  close: "M5 5l14 14M19 5L5 19",
  courses: "M12 6C9 4 6 4 3 5v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1zv14",
  download: "M12 3v12M7 10l5 5 5-5M4 20h16",
  exams: "M6 3h9l4 4v14H6zM15 3v4h4M9 13l2 2 4-4",
  fees: "M3 7h18v13H3zM3 7l13-4v4M16 14h2",
  grades: "M4 20V10M10 20V4M16 20v-7M2 20h20",
  home: "M3 11l9-8 9 8M5 10v10h14V10",
  homework: "M8 4h8v3H8zM8 5H5v16h14V5h-3M9 12h6M9 16h6",
  language: "M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c-5 5-5 13 0 18 5-5 5-13 0-18",
  library: "M4 4h4v16H4zM10 4h4v16h-4zM16 6l4-1 2 14-4 1z",
  "live-class": "M3 5h13v13H3zM16 10l5-3v9l-5-3",
  messages: "M4 4h16v13H9l-5 4z",
  offline: "M3 9a13 13 0 0118 0M6.5 13a8 8 0 0111 0M12 18h.01M4 3l16 18",
  security: "M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z",
  settings: "M4 7h16M4 17h16M9 4v6M15 14v6",
  students: "M9 11a4 4 0 100-8 4 4 0 000 8zM2 21a7 7 0 0114 0M17 4a4 4 0 010 7M18 14a7 7 0 014 7",
  transport: "M5 4h14v13H5zM5 11h14M8 17v3M16 17v3",
} as const

export type FayaIconName = keyof typeof PATHS

/**
 * An icon beside a word is decoration and hidden from screen readers.
 * An icon alone needs `label`.
 */
export function FayaIcon({ name, label, ...props }: { name: FayaIconName; label?: string } & Omit<SVGProps<SVGSVGElement>, "name">) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={24}
      height={24}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      {...props}
    >
      <path d={PATHS[name]} />
    </svg>
  )
}

/** A component for one icon, for places that take an icon component (menus, stat cards). */
export function fayaIcon(name: FayaIconName) {
  function Icon(props: Omit<SVGProps<SVGSVGElement>, "name">) {
    return <FayaIcon name={name} {...props} />
  }
  Icon.displayName = `FayaIcon(${name})`
  return Icon
}
