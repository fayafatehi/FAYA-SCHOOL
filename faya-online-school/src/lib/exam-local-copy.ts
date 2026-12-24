// Exam answers kept on the student's device until the server has them, so a
// dropped connection or a closed tab loses nothing. The copy is filed under the
// attempt, holds only answers the server has not confirmed, and is removed as
// soon as it has.

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">

const key = (attemptId: string) => `faya-exam-answers:${attemptId}`

function deviceStore(): Store | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage
  } catch {
    return null // storage switched off in the browser
  }
}

export function readLocalAnswers(attemptId: string, store: Store | null = deviceStore()): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(store?.getItem(key(attemptId)) ?? "{}")
    if (!parsed || typeof parsed !== "object") return {}
    return Object.fromEntries(Object.entries(parsed).filter((e): e is [string, string] => typeof e[1] === "string"))
  } catch {
    return {}
  }
}

export function writeLocalAnswers(attemptId: string, answers: Record<string, string>, store: Store | null = deviceStore()): void {
  try {
    if (Object.keys(answers).length === 0) store?.removeItem(key(attemptId))
    else store?.setItem(key(attemptId), JSON.stringify(answers))
  } catch {
    // Full or blocked storage: the server copy still works.
  }
}

/** The answers that differ from what the server confirmed. */
export function unsavedAnswers(current: Record<string, string>, confirmed: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(current).filter(([id, value]) => (confirmed[id] ?? "") !== value))
}
