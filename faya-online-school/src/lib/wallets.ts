// M2: the school's own mobile-money wallets. The list lives in the Setting row
// "finance.wallets" as JSON with a stable id per wallet; it ships EMPTY — no
// brand names in the code, the school names its own wallets on the online
// payments screen. A payment by wallet stores the wallet's NAME as it was on
// that day (the list can change later), so receipts and lists stay readable
// even after a wallet is renamed or retired.
import { db } from "@/lib/prisma"

export const WALLETS_SETTING_KEY = "finance.wallets"

export interface WalletConfig {
  /** Stable id — survives edits, referenced by payment/intent requests. */
  id: string
  name: string
  nameAr: string
  /** The school's number in that wallet — the number families send money to. */
  number: string
  active: boolean
}

export function parseWallets(value: string | null | undefined): WalletConfig[] {
  if (!value) return []
  try {
    const parsed: unknown = JSON.parse(value)
    if (!Array.isArray(parsed)) return []
    const wallets: WalletConfig[] = []
    for (const row of parsed) {
      const w = row as Partial<WalletConfig>
      if (typeof w.id !== "string" || !w.id) continue
      if (typeof w.name !== "string" || !w.name.trim()) continue
      if (typeof w.number !== "string" || !w.number.trim()) continue
      wallets.push({
        id: w.id,
        name: w.name.trim(),
        nameAr: typeof w.nameAr === "string" && w.nameAr.trim() ? w.nameAr.trim() : w.name.trim(),
        number: w.number.trim(),
        active: w.active !== false,
      })
    }
    return wallets
  } catch {
    return []
  }
}

export async function getWallets(): Promise<WalletConfig[]> {
  const setting = await db.setting.findUnique({ where: { key: WALLETS_SETTING_KEY } })
  return parseWallets(setting?.value)
}

export function activeWallets(wallets: WalletConfig[]): WalletConfig[] {
  return wallets.filter((w) => w.active)
}

/** A wallet the school can still receive money with: known AND active. */
export function usableWallet(wallets: WalletConfig[], walletId: string | null | undefined): WalletConfig | null {
  if (!walletId) return null
  const hit = wallets.find((w) => w.id === walletId)
  return hit && hit.active ? hit : null
}

/**
 * M2: two payments with the same reference used to go through without a word.
 * The comparison strips every space and folds to one letter case, so
 * "TRF-1", "trf 1" and " trf-1 " are the same reference.
 */
export function normalizeReference(reference: string | null | undefined): string {
  return String(reference ?? "").replace(/\s+/g, "").toLowerCase()
}
