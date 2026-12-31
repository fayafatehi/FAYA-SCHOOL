import type { Metadata } from "next"
import { DriverConsole } from "@/components/app/driver-console"

/**
 * FUT-10 batch 3: the driver console — the screen the bus tablet opens.
 * Public by design: the vehicle's device key is the credential (the same
 * key the GPS pings and the signature posts use); without it the page can
 * do nothing. The school hands the key to the driver with the tablet.
 */
export const metadata: Metadata = {
  title: "Driver console — FAYA",
  robots: { index: false, follow: false },
}

export default function DriverPage() {
  return (
    <main className="container mx-auto max-w-2xl px-4 py-6">
      <DriverConsole />
    </main>
  )
}
