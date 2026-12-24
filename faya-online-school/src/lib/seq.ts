// Sequential reference-number helper.
//
// Application numbers and student numbers are derived from count()+1 against a
// unique column, so two concurrent requests can compute the same number and one
// INSERT fails with Prisma's unique violation (P2002). nextReference retries the
// whole operation, regenerating the number from current data on every attempt.
// Transactions that run under Serializable isolation can also be aborted with
// a serialization conflict (P2034) — retrying those is equally safe, because
// the whole operation re-reads current data.

export async function nextReference<T>(fn: (attempt: number) => Promise<T>, attempts = 3): Promise<T> {
  let lastError: unknown
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await fn(attempt)
    } catch (e) {
      lastError = e
      const code = (e as { code?: string } | null)?.code
      if (code !== "P2002" && code !== "P2034") throw e
    }
  }
  throw lastError
}
