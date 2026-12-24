"use client"

import { useState } from "react"
import { Copy, UserPlus } from "lucide-react"
import { toast } from "sonner"

import { apiRequest } from "@/components/app/api-client"
import { useLocale, useT } from "@/components/app/locale-provider"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { InvitationKind } from "@/lib/invitations"
import { formatDate, interpolate } from "@/lib/utils"

export interface RoleOption {
  key: string
  name: string
  nameAr: string
}

/**
 * Makes the one-time link for one person and shows it once, for staff to copy.
 * `roles` is only for an employee who does not teach.
 */
export function InviteButton({ kind, recordId, name, roles, iconOnly }: { kind: InvitationKind; recordId: string; name: string; roles?: RoleOption[]; iconOnly?: boolean }) {
  const t = useT()
  const i = t.invitations
  const { locale } = useLocale()
  const [open, setOpen] = useState(false)
  const [roleKey, setRoleKey] = useState("")
  const [link, setLink] = useState<{ url: string; expiresAt: string } | null>(null)
  const [saving, setSaving] = useState(false)

  async function create() {
    setSaving(true)
    try {
      const made = await apiRequest<{ path: string; expiresAt: string }>("/api/v1/invitations", {
        method: "POST",
        body: JSON.stringify({ kind, recordId, roleKey: roleKey || undefined }),
      })
      setLink({ url: `${window.location.origin}${made.path}`, expiresAt: made.expiresAt })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link!.url)
      toast.success(i.copied)
    } catch {
      toast.error(i.copyFailed)
    }
  }

  return (
    <>
      <Button
        variant={iconOnly ? "ghost" : "outline"}
        size={iconOnly ? "icon" : "sm"}
        className={iconOnly ? "size-7" : undefined}
        aria-label={interpolate(i.inviteName, { name })}
        onClick={() => {
          setLink(null)
          setOpen(true)
        }}
      >
        <UserPlus className="size-3.5" /> {!iconOnly && i.invite}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{interpolate(i.inviteName, { name })}</DialogTitle>
            <DialogDescription>{kind === "GUARDIAN" ? i.aboutGuardian : i.about}</DialogDescription>
          </DialogHeader>
          {link ? (
            <div className="space-y-3">
              <div className="flex gap-2">
                <Input readOnly dir="ltr" value={link.url} aria-label={i.link} data-testid="invite-link" onFocus={(e) => e.target.select()} />
                <Button onClick={copy}>
                  <Copy className="size-4" /> {i.copy}
                </Button>
              </div>
              <p className="text-muted-foreground text-sm">{interpolate(i.linkNote, { date: formatDate(link.expiresAt, locale) })}</p>
            </div>
          ) : (
            <div className="space-y-4">
              {roles && (
                <div className="space-y-1.5">
                  <Label htmlFor="invite-role">{i.role}</Label>
                  <Select value={roleKey} onValueChange={setRoleKey}>
                    <SelectTrigger id="invite-role" className="w-full">
                      <SelectValue placeholder={i.chooseRole} />
                    </SelectTrigger>
                    <SelectContent>
                      {roles.map((r) => (
                        <SelectItem key={r.key} value={r.key}>
                          {locale === "ar" ? r.nameAr : r.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <Button className="w-full" onClick={create} disabled={saving || (!!roles && !roleKey)}>
                {saving ? i.saving : i.makeLink}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
