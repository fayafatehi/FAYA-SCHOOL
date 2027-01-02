// U1: the exact bodies the security page and the sign-in page send. The tests
// send exactly what the screen builds, so both use these functions.
import { z } from "zod"

import { newPasswordSchema } from "@/lib/auth/password"

export function buildChangePasswordBody(form: { currentPassword: string; newPassword: string }) {
  return { currentPassword: form.currentPassword, newPassword: form.newPassword }
}

export function buildMfaConfirmBody(form: { code: string }) {
  return { code: form.code.trim() }
}

export function buildMfaDisableBody(form: { password: string; code: string }) {
  return { password: form.password, code: form.code.trim() }
}

export function buildRecoveryRegenerateBody(form: { password: string; code: string }) {
  return { password: form.password, code: form.code.trim() }
}

/** The users-page reset (staff, lost phone). */
export function buildMfaResetBody(form: { reason: string }) {
  return { reason: form.reason.trim() }
}

/** The school's rule: which staff roles must have two-step sign-in. */
export function buildMfaRequiredBody(form: { roleKeys: string[] }) {
  return { roleKeys: form.roleKeys }
}

export const changePasswordFormSchema = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: newPasswordSchema,
  })
  .refine((v) => v.currentPassword !== v.newPassword, { message: "The new password must be a different one" })
