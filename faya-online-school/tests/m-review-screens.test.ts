/**
 * The daily closing on the screen, rendered without a browser: sending back
 * has a field for the reason and really sends it, the fields to count follow
 * the money, and a confirmed closing can still be printed.
 */
const mockState: unknown[] = []
let mockSlot = 0
const mockButtons: { onClick?: () => void; children?: unknown }[] = []
const mockInputs: { id?: string; value?: string; onChange?: (e: { target: { value: string } }) => void }[] = []
const mockCalls: { url: string; body: unknown }[] = []

jest.mock("react", () => ({
  ...jest.requireActual("react"),
  useState: (initial: unknown) => {
    const slot = mockSlot++
    if (!(slot in mockState)) mockState[slot] = initial
    return [mockState[slot], (value: unknown) => { mockState[slot] = value }]
  },
}))
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }))
jest.mock("@/components/ui/tabs", () => {
  const { createElement } = jest.requireActual("react")
  const show = ({ children }: { children?: unknown }) => createElement("div", null, children)
  return { Tabs: show, TabsContent: show, TabsList: show, TabsTrigger: show }
})
jest.mock("@/components/ui/dialog", () => {
  const { createElement } = jest.requireActual("react")
  const show = ({ children }: { children?: unknown }) => createElement("div", null, children)
  return { Dialog: ({ open, children }: { open: boolean; children: unknown }) => (open ? createElement("dialog", null, children) : null), DialogContent: show, DialogFooter: show, DialogHeader: show, DialogTitle: show, DialogDescription: show }
})
jest.mock("@/components/ui/button", () => {
  const { createElement } = jest.requireActual("react")
  return { Button: (props: { onClick?: () => void; children?: unknown }) => { mockButtons.push(props); return createElement("span", null, props.children) } }
})
jest.mock("@/components/ui/input", () => ({ Input: (props: { id?: string }) => { mockInputs.push(props); return null } }))
jest.mock("@/components/app/locale-provider", () => {
  const en = jest.requireActual("@/lib/i18n/dictionaries/en").default
  return { useT: () => en, useLocale: () => ({ locale: "en" }) }
})
jest.mock("@/components/app/api-client", () => ({
  ApiError: class extends Error {},
  apiRequest: async (url: string, init?: { body?: string }) => { mockCalls.push({ url, body: init?.body ? JSON.parse(init.body) : undefined }); return { items: [], channels: [], older: null, lines: [] } },
}))

import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

import en from "@/lib/i18n/dictionaries/en"
import ar from "@/lib/i18n/dictionaries/ar"
import { ClosingsTab } from "@/components/app/finance-client"

const line = (method: string, walletName: string | null = null) => ({ id: method, method, walletName, countPayments: 1, received: 10, givenBack: 0, expected: 10, counted: 10, difference: 0 })
const closing = (status: string, lines = [line("CASH")]) => ({ id: "c1", closingNo: "CLS-2027-0001", from: "2027-01-01T00:00:00Z", to: "2027-01-01T12:00:00Z", status, note: null, sentBackReason: null, closedBy: "A", confirmedBy: null, confirmedAt: null, lines })

function show() {
  mockSlot = 0
  mockButtons.length = 0
  mockInputs.length = 0
  return renderToStaticMarkup(createElement(ClosingsTab, { wallets: [{ id: "w", name: "W One", nameAr: "محفظة", number: "1", active: true }], canApprove: true, onSaved: () => undefined }))
}
const press = (label: string) => {
  const hit = mockButtons.filter((b) => JSON.stringify(b.children ?? "").includes(JSON.stringify(label).slice(1, -1))).pop()
  if (!hit?.onClick) throw new Error(`no button "${label}"`)
  hit.onClick()
}
const t = en.financeExtra

beforeEach(() => { mockState.length = 0; mockCalls.length = 0; show() })
// useState calls of the tab, in order: the list, the money that waits, the
// older money, and whether it is still loading.
const set = (items: unknown[], waiting: unknown[] = []) => { mockState[0] = items; mockState[1] = waiting; mockState[3] = false }

it("sending back asks for the reason and sends it", async () => {
  set([closing("OPEN")])
  show(); press(t.sendBack)
  show()
  const field = mockInputs.find((i) => i.id === "closing-send-back")
  expect(field).toBeDefined()
  field!.onChange!({ target: { value: "count the drawer again" } })
  show(); press(t.sendBack)
  await new Promise((r) => setTimeout(r, 0))
  expect(mockCalls).toContainEqual({ url: "/api/v1/finance/closings/c1", body: { action: "SEND_BACK", reason: "count the drawer again" } })
})

it("the fields follow the money that waits, and say which have to be counted", () => {
  set([], [{ method: "MANUAL", walletName: null }, { method: "WALLET", walletName: "Old name" }])
  const html = show()
  for (const label of ["Office payment", "Mobile wallet: Old name", "Cash", "Bank transfer", "Mobile wallet: W One"]) expect(html).toContain(label)
  expect(html.match(/>\*</g)).toHaveLength(2)
})

it("a closing that was sent back can only be counted again", () => {
  set([closing("SENT_BACK")])
  const html = show()
  expect(html).toContain(t.recount)
  expect(html).not.toContain(t.confirmClosing + "<")
  expect(html).toContain(t.closingSentBack)
})

it("a confirmed closing can be printed, and no state shows as a code", () => {
  set([closing("CONFIRMED")])
  const html = show()
  expect(html).toContain("/admin/print/closing/c1")
  expect(html).not.toContain("CONFIRMED")
})

it("the Arabic words say payments", () => {
  // The screen once said "burials" for an inactive wallet.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const source = (require("node:fs") as typeof import("node:fs")).readFileSync("src/components/app/online-payments-client.tsx", "utf8")
  expect(source + JSON.stringify(ar)).not.toMatch(/دفنًا|يُخذ/)
})
