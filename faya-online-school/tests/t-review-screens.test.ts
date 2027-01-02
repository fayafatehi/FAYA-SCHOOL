/**
 * The import screen, rendered without a browser: the questions that only
 * staff can answer are there, an answer runs the trial again before the
 * import, faults stop the import until staff choose the good rows, and the
 * take-back says what stays and why. Both languages.
 */
const mockState: unknown[] = []
let mockSlot = 0
let mockLocale: "en" | "ar" = "en"
type Press = { onClick?: () => unknown; disabled?: boolean; children?: unknown }
const mockButtons: Press[] = []
const mockInputs: { id?: string; onChange?: (e: unknown) => void }[] = []
const mockCalls: { url: string; body?: Record<string, unknown> }[] = []
const mockAnswers: unknown[] = []

jest.mock("react", () => ({
  ...jest.requireActual("react"),
  useEffect: () => undefined,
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
  return { Dialog: ({ open, children }: { open: boolean; children: unknown }) => (open ? createElement("dialog", null, children) : null), DialogContent: show, DialogFooter: show, DialogHeader: show, DialogTitle: show }
})
jest.mock("@/components/ui/button", () => {
  const { createElement } = jest.requireActual("react")
  return { Button: (props: Press) => { mockButtons.push(props); return createElement("button", { disabled: props.disabled }, props.children) } }
})
jest.mock("@/components/ui/input", () => ({ Input: (props: { id?: string }) => { mockInputs.push(props); return null } }))
jest.mock("@/components/app/locale-provider", () => ({
  useT: () => jest.requireActual(`@/lib/i18n/dictionaries/${mockLocale}`).default,
  useLocale: () => ({ locale: mockLocale }),
}))
jest.mock("@/components/app/api-client", () => ({
  ApiError: class extends Error {},
  apiRequest: async (url: string, init?: { body?: string }) => { mockCalls.push({ url, body: init?.body ? JSON.parse(init.body) : undefined }); return mockAnswers.shift() ?? { items: [] } },
}))

import { createElement, isValidElement, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"

import en from "@/lib/i18n/dictionaries/en"
import ar from "@/lib/i18n/dictionaries/ar"
import { ImportClient } from "@/components/app/import-client"

const all = { classes: true, fees: true, staff: true, students: true, guardians: true }
// The order of the screen's own states.
const SLOT = { kind: 0, source: 1, fileName: 2, trial: 3, choices: 4, answered: 5, busy: 6, onlyGood: 7, past: 8, undo: 9, undoReason: 10 }

function show() {
  mockSlot = 0
  mockButtons.length = 0
  mockInputs.length = 0
  return renderToStaticMarkup(createElement(ImportClient, { can: all }))
}
const words = (n: ReactNode): string => (Array.isArray(n) ? n.map(words).join("") : isValidElement(n) ? words((n.props as { children?: ReactNode }).children) : n === null || n === undefined || typeof n === "boolean" ? "" : String(n))
const button = (text: string) => mockButtons.find((b) => words(b.children as ReactNode).includes(text))

const match = { id: "g1", fullName: "Mona Saleh", fullNameAr: "منى صالح", relationship: "MOTHER", phone: "0771000001", hasLogin: true, blocked: false, sameName: true, children: [{ id: "s", number: "FAYA-STU-0004", fullName: "Lina", fullNameAr: "لينا" }] }
const answer = (counts: object, rows: object[]) => ({ kind: "students", schoolYear: { name: "2026-2027", nameAr: "2026-2027" }, counts: { new: 0, exists: 0, faults: 0, undecided: 0, ...counts }, rows, unknownColumns: ["Salary"], columns: ["fullName", "dateOfBirth", null], headers: ["Name", "Date of birth", "Salary"], preview: [["Omar", "05/04/2013", "1"]], seats: [{ name: "Grade 5 - A", nameAr: "الصف 5 - A", missing: 3 }], withoutClass: 0 })
const row = (line: number, status: string, more: object = {}) => ({ line, status, faults: [], differs: [], remarks: [], ...more })

beforeEach(() => {
  mockState.length = 0
  mockCalls.length = 0
  mockAnswers.length = 0
  mockLocale = "en"
  mockState[SLOT.kind] = "students"
  mockState[SLOT.source] = { bytes: null, text: "Name\nOmar" }
})

describe("the import screen", () => {
  it("asks who the guardian is, and checks again before it imports", async () => {
    show()
    mockAnswers.push(answer({ undecided: 1 }, [row(2, "ask", { guardians: [{ key: "k", name: "Mona Saleh", phone: "0771000001", choice: null, matches: [match] }] })]))
    await button(en.import.trial)!.onClick!()
    const html = show()
    expect(html).toContain(en.import.guardianQuestion.replace(/'/g, "&#x27;"))
    expect(html).toContain("FAYA-STU-0004")
    expect(html).toContain(en.import.hasLogin)
    expect(html).toContain("5 April 2013")
    expect(html).toContain("Grade 5 - A: 3 seats are missing")
    expect(html).toContain("Salary")
    expect(button(`${en.import.importNow}:`)!.disabled).toBe(true)

    // Staff answer: the import waits for a new trial, which carries the answer.
    mockState[SLOT.choices] = { guardian: { k: "same:g1" } }
    mockState[SLOT.answered] = true
    mockState[SLOT.trial] = answer({ new: 1 }, [])
    show()
    expect(button(`${en.import.importNow}:`)!.disabled).toBe(true)
    mockAnswers.push(answer({ new: 1 }, [row(2, "new")]))
    await button(en.import.trialAgain)!.onClick!()
    expect(mockCalls.at(-1)!.body).toMatchObject({ mode: "trial", choices: { guardian: { k: "same:g1" } } })
    show()
    expect(button(`${en.import.importNow}:`)!.disabled).toBe(false)
    mockAnswers.push({ importNo: "IMP-2027-0001", counts: { new: 1 } })
    await button(`${en.import.importNow}:`)!.onClick!()
    expect(mockCalls.find((c) => c.body?.mode === "commit")!.body).toMatchObject({ choices: { guardian: { k: "same:g1" } }, expected: { new: 1, undecided: 0 }, onlyGood: false })
  })

  it("stops at faults until staff choose the good rows, and shows them in Arabic", () => {
    mockLocale = "ar"
    mockState[SLOT.trial] = answer({ new: 1, faults: 1, exists: 1 }, [
      row(2, "fault", { faults: [{ line: 2, column: "dateOfBirth", code: "DATE_UNREAL", params: { value: "30.2.2014" }, message: "x" }] }),
      row(3, "exists", { differs: [{ column: "address", code: "DIFFERS", params: { column: "address", from: "عدن", to: "صنعاء" }, message: "x" }] }),
      row(4, "ask", { person: { matches: [match.children[0]], line: null, choice: null } }),
    ])
    const html = show()
    expect(html).toContain("تاريخ الميلاد: 30.2.2014 ليس تاريخاً صحيحاً")
    expect(html).toContain("العنوان: عدن ← صنعاء")
    expect(html).toContain(ar.import.personQuestion)
    expect(html).toContain("لينا")
    expect(button(`${ar.import.importNow}:`)!.disabled).toBe(true)
    mockState[SLOT.onlyGood] = true
    show()
    expect(button(`${ar.import.importNow}:`)!.disabled).toBe(false)
  })

  it("lists past imports in words, and the take-back by kind, number and reason", () => {
    mockState[SLOT.past] = [{ id: "j", importNo: "IMP-2027-0001", kind: "students", counts: JSON.stringify({ new: 3, exists: 0, faults: 1, undecided: 0 }), status: "PARTLY_TAKEN_BACK", reason: "Wrong file", createdAt: "2027-01-02T00:00:00Z" }]
    mockState[SLOT.undo] = {
      jobId: "j", importNo: "IMP-2027-0001", kind: "students", status: "DONE",
      go: [{ model: "Student", recordId: "a", label: "FAYA-STU-0009", canGo: true, code: null, uses: [], reason: "" }],
      stay: [{ model: "Student", recordId: "b", label: "FAYA-STU-0010", canGo: false, code: "USED", uses: [{ model: "AttendanceRecord", count: 2 }], reason: "x" }],
    }
    const html = show()
    expect(html).toContain("New: 3 · Faults: 1")
    expect(html).toContain("Partly taken back")
    expect(html).not.toMatch(/PARTLY_TAKEN_BACK|AttendanceRecord|\{&quot;new/)
    expect(html).toContain("FAYA-STU-0009")
    expect(html).toContain("Student: Used by: attendance (2)")
    expect(mockInputs.some((i) => i.id === "undo-reason")).toBe(true)
  })

  it("has every text in both languages", () => {
    expect(Object.keys(ar.import).sort()).toEqual(Object.keys(en.import).sort())
  })
})
