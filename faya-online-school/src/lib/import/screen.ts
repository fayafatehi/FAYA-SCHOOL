// What the import screen sends, for the screen and the tests: one function
// for each request, so that a test sends exactly what staff send.
import type { Choices, Counts } from "./core"
import type { UndoPreview } from "./undo"

/** What is imported: a file's bytes, or the pasted cells. */
export interface Source {
  bytes: Uint8Array | null
  text: string
}

/** Base64 in small parts: a browser cannot take a whole file as the
 *  arguments of one call, and failed without a word above 125 KB. */
export function toBase64(bytes: Uint8Array): string {
  let binary = ""
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

const content = (source: Source) => (source.bytes ? { bytesBase64: toBase64(source.bytes) } : { text: source.text })

export function buildTrialBody(source: Source, choices: Choices) {
  return { ...content(source), mode: "trial" as const, choices }
}

export function buildImportBody(source: Source, choices: Choices, expected: Counts, onlyGood: boolean) {
  return { ...content(source), mode: "commit" as const, choices, expected, onlyGood }
}

export function buildUndoBody(preview: UndoPreview, reason: string) {
  const plan = (rows: UndoPreview["go"]) => rows.map((r) => ({ model: r.model, recordId: r.recordId }))
  return { jobId: preview.jobId, mode: "confirm" as const, reason: reason.trim(), expected: { go: plan(preview.go), stay: plan(preview.stay) } }
}
