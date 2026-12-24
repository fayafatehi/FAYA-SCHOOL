/**
 * In the all-children view each card's buttons act for that card's child. The
 * screen is rendered without a browser: the buttons and the two dialogs are
 * replaced by stand-ins that record what they were given.
 */
type Press = { label: string; onClick: () => void }

const mockState: unknown[] = []
let mockSlot = 0
const mockPresses: Press[] = []
const mockDialogs: Record<string, Record<string, unknown>> = {}

// Keeps state between two renders, which rendering to text does not do itself.
jest.mock("react", () => ({
  ...jest.requireActual("react"),
  useState: (initial: unknown) => {
    const slot = mockSlot++
    if (!(slot in mockState)) mockState[slot] = initial
    return [mockState[slot], (value: unknown) => { mockState[slot] = value }]
  },
}))
jest.mock("@/components/ui/button", () => ({
  Button: ({ children, onClick }: { children: unknown[]; onClick: () => void }) => {
    mockPresses.push({ label: String(children[children.length - 1]), onClick })
    return null
  },
}))
jest.mock("@/components/app/portal/parent-appointments", () => ({ AppointmentRequestDialog: (props: Record<string, unknown>) => { mockDialogs.meeting = props; return null } }))
jest.mock("@/components/app/portal/parent-absences", () => ({ PermissionRequestDialog: (props: Record<string, unknown>) => { mockDialogs.permission = props; return null } }))
jest.mock("@/components/app/portal/study-coach-card", () => ({ StudyCoachCard: () => null }))
jest.mock("@/components/app/portal/early-warning-card", () => ({ EarlyWarningCard: () => null }))
jest.mock("@/components/app/locale-provider", () => {
  const en = jest.requireActual("@/lib/i18n/dictionaries/en").default
  return { useT: () => en, useLocale: () => ({ locale: "en" }) }
})

import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

import { ParentOverview } from "@/components/app/portal/parent-overview"
import en from "@/lib/i18n/dictionaries/en"

const children = [
  { studentId: "s1", fullName: "Amal" },
  { studentId: "s2", fullName: "Badr" },
  { studentId: "s3", fullName: "Dalia" },
] as never[]

function render() {
  mockSlot = 0
  mockPresses.length = 0
  renderToStaticMarkup(createElement(ParentOverview, { selected: children, allChildren: children }))
}
const buttons = (label: string) => mockPresses.filter((b) => b.label.trim() === label)

it("each card's buttons open the dialog for that card's child", () => {
  render()
  expect(mockDialogs.meeting.open).toBe(false)
  expect(mockDialogs.permission.open).toBe(false)

  for (const [i, [id, name]] of [["s1", "Amal"], ["s2", "Badr"], ["s3", "Dalia"]].entries()) {
    buttons(en.appointments.requestMeeting)[i].onClick()
    buttons(en.permissionRequests.newRequest)[i].onClick()
    render()
    expect(mockDialogs.meeting).toMatchObject({ open: true, defaultStudentId: id })
    expect(mockDialogs.permission).toMatchObject({ open: true, studentId: id, studentName: name })
  }
})
