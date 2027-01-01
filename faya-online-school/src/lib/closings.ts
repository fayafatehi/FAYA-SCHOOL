// M5: the arithmetic of the daily closing, shared by closing a day and by
// counting again. Money is grouped by channel: the method, and the wallet's
// name for wallet money.
import { z } from "zod"

import { moreThanTwoDecimals, round2 } from "@/lib/finance-extras"
import { MONEY_TOLERANCE } from "@/lib/invoice-money"

/** MANUAL is money that the office took for a family's payment request. */
export const CLOSING_METHODS = ["CASH", "BANK_TRANSFER", "CARD", "ONLINE", "WALLET", "MANUAL", "OTHER"] as const

export const countSchema = z.object({
  counted: z
    .array(
      z.object({
        method: z.enum(CLOSING_METHODS),
        walletName: z.string().trim().max(60).optional().or(z.literal("")),
        amount: z.number().min(0).refine((v) => !moreThanTwoDecimals(v), "Amounts carry at most two decimals"),
      })
    )
    .max(40),
  note: z.string().trim().max(500).optional().or(z.literal("")),
})

export interface Channel {
  method: string
  walletName: string | null
}

export interface ClosingLineRow extends Channel {
  countPayments: number
  received: number
  givenBack: number
  expected: number
  counted: number | null
  difference: number | null
}

type Money = { method: string | null; walletName: string | null; amount: number }

const keyOf = (c: { method: string | null; walletName?: string | null }) => `${c.method || "OTHER"}|${c.walletName || ""}`

/** The channels that hold money, without any sum: what somebody has to count. */
export function channelsOf(money: { method: string | null; walletName: string | null }[]): Channel[] {
  const seen = new Map<string, Channel>()
  for (const m of money) if (!seen.has(keyOf(m))) seen.set(keyOf(m), { method: m.method || "OTHER", walletName: m.walletName || null })
  return [...seen.values()].sort((a, b) => keyOf(a).localeCompare(keyOf(b)))
}

export type Settled =
  | { ok: true; lines: ClosingLineRow[] }
  | { ok: false; code: "COUNT_MISSING" | "VALIDATION_ERROR"; message: string; details?: { channels: Channel[] } }

/**
 * Compares what was counted with what came in and went out. Every channel
 * that holds money has to be counted (0 is an answer, silence is not), and a
 * difference needs a reason.
 */
export function settle(payments: Money[], refunds: Money[], body: z.infer<typeof countSchema>): Settled {
  const counted = new Map(body.counted.map((c) => [keyOf(c), { method: c.method as string, walletName: c.walletName || null, amount: round2(c.amount) }]))
  const channels = channelsOf([...payments, ...refunds])

  const missing = channels.filter((c) => !counted.has(keyOf(c)))
  if (missing.length > 0) {
    return { ok: false, code: "COUNT_MISSING", message: "There is money that was not counted. Count every way of payment, also when it is 0.", details: { channels: missing } }
  }

  const held = new Set(channels.map(keyOf))
  const extra = [...counted.entries()].filter(([k, c]) => !held.has(k) && c.amount > MONEY_TOLERANCE).map(([, c]) => ({ method: c.method, walletName: c.walletName }))
  const sumOf = (rows: Money[], key: string) => round2(rows.filter((r) => keyOf(r) === key).reduce((s, r) => s + r.amount, 0))

  const lines = [...channels, ...extra].map((c): ClosingLineRow => {
    const key = keyOf(c)
    const received = sumOf(payments, key)
    const givenBack = sumOf(refunds, key)
    const expected = round2(received - givenBack)
    const amount = counted.get(key)!.amount
    return { ...c, countPayments: payments.filter((p) => keyOf(p) === key).length, received, givenBack, expected, counted: amount, difference: round2(amount - expected) }
  })

  if (lines.some((l) => Math.abs(l.difference ?? 0) > MONEY_TOLERANCE) && !(body.note ?? "").trim()) {
    return { ok: false, code: "VALIDATION_ERROR", message: "A difference needs a reason" }
  }
  return { ok: true, lines }
}
