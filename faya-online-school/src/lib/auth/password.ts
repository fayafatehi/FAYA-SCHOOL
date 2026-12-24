import bcrypt from "bcryptjs"
import { z } from "zod"

const COST = 10

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, COST)
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash)
}

/** The password rule for logins that people choose themselves. */
export const newPasswordSchema = z
  .string()
  .min(10)
  .max(72)
  .refine((v) => /\p{L}/u.test(v) && /\d/.test(v), { message: "Use at least one letter and one digit" })
