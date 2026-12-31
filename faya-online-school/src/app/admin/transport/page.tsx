import { getFreshSession } from "@/lib/auth/fresh-session"
import { hasPermission } from "@/lib/rbac"
import { staffHasPermission } from "@/lib/student-access"
import { TransportClient } from "@/components/app/transport-client"
import { TransportLivePanel } from "@/components/app/transport-live-panel"
import { TransportSignaturesPanel } from "@/components/app/transport-signatures-panel"
import { ForbiddenScreen } from "@/components/app/forbidden"

/** Phase 7: transportation administration (vehicles, routes, student assignments). */
export default async function TransportPage() {
  const session = await getFreshSession()
  if (!session || !hasPermission(session.perms, "transport:read")) return <ForbiddenScreen />

  return (
    <div className="space-y-6">
      {/* FUT-10: live GPS positions (device-ping driven) */}
      <TransportLivePanel />
      {/* FUT-10 batch 2: signed handover records */}
      <TransportSignaturesPanel />
      <TransportClient canManage={hasPermission(session.perms, "transport:manage")} canManagePickups={staffHasPermission(session.roles, "guardians:manage")} />
    </div>
  )
}
