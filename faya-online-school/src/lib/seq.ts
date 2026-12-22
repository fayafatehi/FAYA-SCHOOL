// Sequential reference-number helper.
//
// Application numbers and student numbers are derived from count()+1 against a
// unique column, so two concurrent requests can compute the same number and one
// INSERT fails with Prisma's unique violation (P2002). nextReference retries the
// whole operation, regenerating the number from current data on every attempt.

export async function nextReference<T>(fn: (attempt: number) => Promise<T>, attempts = 3): Promise<T> {
  let lastError: unknown
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await fn(attempt)
    } catch (e) {
      lastError = e
      if ((e as { code?: string } | null)?.code !== "P2002") throw e
    }
  }
  throw lastError
}
