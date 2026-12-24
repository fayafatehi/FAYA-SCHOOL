"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useT } from "@/components/app/locale-provider"

export function useConfirm() {
  const t = useT()
  const [state, setState] = useState<{
    open: boolean
    title?: string
    description?: string
    confirmLabel?: string
    onConfirm?: () => Promise<void>
  }>({ open: false })

  const confirm = (opts: { title?: string; description?: string; confirmLabel?: string; onConfirm: () => Promise<void> }) => {
    setState({ open: true, ...opts })
  }

  const element = (
    <Dialog open={state.open} onOpenChange={(o) => !o && setState((s) => ({ ...s, open: false }))}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{state.title ?? t.common.confirmDelete}</DialogTitle>
          {state.description && <DialogDescription>{state.description}</DialogDescription>}
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => setState((s) => ({ ...s, open: false }))}>
            {t.common.cancel}
          </Button>
          <Button
            variant={state.confirmLabel ? "default" : "destructive"}
            onClick={async () => {
              setState((s) => ({ ...s, open: false }))
              await state.onConfirm?.()
            }}
          >
            {state.confirmLabel ?? t.common.delete}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )

  return { confirm, confirmDialog: element }
}

/** Deletes via API with toast feedback; returns true on success. */
export async function deleteResource(url: string, successMsg: string, errorMsg: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: "DELETE" })
    const body = await res.json().catch(() => null)
    if (!res.ok || !body?.ok) throw new Error(body?.error?.message ?? errorMsg)
    toast.success(successMsg)
    return true
  } catch (e) {
    toast.error(e instanceof Error ? e.message : errorMsg)
    return false
  }
}
