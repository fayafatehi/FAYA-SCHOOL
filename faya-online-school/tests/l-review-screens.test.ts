/**
 * Two screens rendered without a browser: the paper answer form can really be
 * saved, and the chat says why it is closed before a student writes anything.
 */
type SelectProps = { value: string; onValueChange: (v: string) => void }

const mockState: unknown[] = []
let mockSlot = 0
const mockSelects: SelectProps[] = []
const mockButtons: { disabled?: boolean; onClick?: () => void }[] = []
let mockResource: unknown = null

jest.mock("react", () => ({
  ...jest.requireActual("react"),
  useState: (initial: unknown) => {
    const slot = mockSlot++
    if (!(slot in mockState)) mockState[slot] = initial
    return [mockState[slot], (value: unknown) => { mockState[slot] = value }]
  },
}))
jest.mock("@/components/ui/button", () => ({ Button: (props: { disabled?: boolean; onClick?: () => void }) => { mockButtons.push(props); return null } }))
jest.mock("@/components/ui/select", () => {
  const { createElement, Fragment } = jest.requireActual("react")
  const show = ({ children }: { children: unknown }) => createElement(Fragment, null, children)
  return {
    Select: (props: SelectProps & { children: unknown }) => { mockSelects.push(props); return show(props) },
    SelectTrigger: show, SelectContent: show,
    SelectItem: ({ value, children }: { value: string; children: unknown }) => createElement("i", { "data-value": value }, children),
    SelectValue: ({ placeholder }: { placeholder: string }) => createElement("b", null, placeholder),
  }
})
jest.mock("@/components/app/locale-provider", () => {
  const en = jest.requireActual("@/lib/i18n/dictionaries/en").default
  return { useT: () => en, useLocale: () => ({ locale: "en" }) }
})
jest.mock("@/components/app/portal/portal-shell", () => {
  const { createElement } = jest.requireActual("react")
  return {
    PortalSection: ({ children }: { children: unknown }) => createElement("section", null, children),
    PortalEmpty: ({ title }: { title: string }) => createElement("p", null, title),
    usePortalResource: () => ({ loading: false, error: null, data: mockResource }),
    loadJson: jest.fn(),
  }
})

import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

import { ConsentsCard } from "@/components/app/student-consents-card"
import { StudyChatCard } from "@/components/app/portal/study-chat-card"
import en from "@/lib/i18n/dictionaries/en"

function render(component: React.FunctionComponent<never>, props: object = {}) {
  mockSlot = 0
  mockSelects.length = 0
  mockButtons.length = 0
  return renderToStaticMarkup(createElement(component as React.FunctionComponent, props))
}

beforeEach(() => { mockState.length = 0 })

it("the paper form offers the guardians by name, chooses nobody, and can be saved once all is chosen", async () => {
  mockState[0] = {
    studentId: "s1", studentName: "Amal",
    kinds: [{ key: "AI_HELPER", titleEn: "AI study helper", titleAr: "مساعد", value: "NO", decided: "unanswered" }],
    guardians: [{ guardianId: "g1", guardianUserId: null, name: "Huda Saleh" }],
    paperKinds: [{ key: "WHATSAPP", titleEn: "WhatsApp messages", titleAr: "واتساب" }],
  }
  const card = () => render(ConsentsCard as never, { studentId: "s1", canPaper: true })
  const html = card()
  expect(html).toContain("AI study helper") // not the raw key
  expect(html).toContain('<i data-value="g1">Huda Saleh</i>')
  expect(mockSelects.map((s) => s.value)).toEqual(["", "", ""])
  expect(mockButtons[0].disabled).toBe(true)

  for (const [i, value] of ["g1", "WHATSAPP", "YES"].entries()) {
    mockSelects[i].onValueChange(value)
    card()
    expect(mockButtons[0].disabled).toBe(i < 2)
  }
  const fetchMock = jest.fn().mockResolvedValue({ json: async () => ({ ok: true, data: mockState[0] }) })
  global.fetch = fetchMock as never
  mockButtons[0].onClick?.()
  await new Promise((r) => setTimeout(r, 0))
  expect(fetchMock.mock.calls[0][0]).toBe("/api/v1/consents/paper")
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ studentId: "s1", kind: "WHATSAPP", value: "YES", guardianId: "g1" })
})

it.each([["AI_OFF", en.studyChat.schoolOff], ["AI_CONSENT_REQUIRED", en.studyChat.consentMissing], ["DAILY_LIMIT", en.studyChat.dailyLimit]])("the chat says why it is closed: %s", (assistant, text) => {
  mockResource = { chatEnabled: true, voiceEnabled: true, assistant, students: [] }
  const html = render(StudyChatCard as never).replace(/&#x27;/g, "'")
  expect(html).toContain(text)
  expect(html).not.toContain("textarea")
})

it("the chat is open when the school and the family agreed", () => {
  mockResource = { chatEnabled: true, voiceEnabled: true, assistant: "READY", students: [] }
  expect(render(StudyChatCard as never)).toContain("textarea")
})
