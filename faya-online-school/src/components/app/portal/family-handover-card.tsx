"use client"

import { useEffect } from "react"
import { useT } from "@/components/app/locale-provider"
import { PortalSection, usePortalResource, loadJson } from "@/components/app/portal/portal-shell"
import { HandoverSignaturesList, type HandoverSignature } from "@/components/app/transport-signatures-panel"

interface FamilyHandoverPayload {
  role: string
  handovers: HandoverSignature[]
}

/**
 * FUT-10 batch 2: the family's handover signatures — proof of who took the
 * child aboard and who received them, with the drawing as signed. The
 * endpoint is role-scoped server side (own children only). Families with no
 * recorded handovers see nothing — the card stays out of the way.
 */
export function FamilyHandoverCard() {
  const t = useT()
  const ts = t.transportSignatures
  const resource = usePortalResource<FamilyHandoverPayload>(() => loadJson<FamilyHandoverPayload>("/api/v1/transport/signatures"))
  const { refetch } = resource

  useEffect(() => {
    const timer = setInterval(() => refetch(), 30_000)
    return () => clearInterval(timer)
  }, [refetch])

  if (resource.loading) return null
  if (resource.error || !resource.data) return null
  if (resource.data.handovers.length === 0) return null

  return (
    <PortalSection title={ts.title}>
      <HandoverSignaturesList handovers={resource.data.handovers} />
    </PortalSection>
  )
}
