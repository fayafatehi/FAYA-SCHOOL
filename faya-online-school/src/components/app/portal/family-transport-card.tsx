"use client"

import { useEffect } from "react"
import { useT } from "@/components/app/locale-provider"
import { PortalSection, usePortalResource, loadJson } from "@/components/app/portal/portal-shell"
import { LivePositionsList, type LiveVehicle } from "@/components/app/transport-live-panel"

interface FamilyLivePayload {
  role: string
  generatedAt: string
  vehicles: (LiveVehicle & { stops: string[] })[]
}

/**
 * FUT-10 batch 1: "where is my bus?" for the student and parent portals.
 * The endpoint is role-scoped server side (own route only), and the list
 * refreshes every 30 s. Families with no transport assignment see nothing —
 * the card stays out of the way.
 */
export function FamilyTransportCard() {
  const t = useT()
  const tl = t.transportLive
  const resource = usePortalResource<FamilyLivePayload>(() => loadJson<FamilyLivePayload>("/api/v1/transport/live"))
  const { refetch } = resource

  useEffect(() => {
    const timer = setInterval(() => refetch(), 30_000)
    return () => clearInterval(timer)
  }, [refetch])

  if (resource.loading) return null
  if (resource.error || !resource.data) return null
  if (resource.data.vehicles.length === 0) return null

  return (
    <PortalSection title={tl.title}>
      <LivePositionsList payload={resource.data} />
    </PortalSection>
  )
}
