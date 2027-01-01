// Sequential reference-number helper.
//
// Application numbers and student numbers are derived from count()+1 against a
// unique column, so two concurrent requests can compute the same number and one
// INSERT fails with Prisma's unique violation (P2002). nextReference retries the
// whole operation, regenerating the number from current data on every attempt.
// Transactions that run under Serializable isolation can also be aborted with
// a serialization conflict (P2034) — retrying those is equally safe, because
// the whole operation re-reads current data. PostgreSQL's own words for it
// (40001, and 40P01 for a deadlock) come back unchanged from a raw statement,
// inside P2010.

function isTransientConflict(e: unknown): boolean {
  const err = e as { code?: string; meta?: { code?: string } } | null
  if (err?.code === "P2002" || err?.code === "P2034") return true
  return err?.code === "P2010" && (err.meta?.code === "40001" || err.meta?.code === "40P01")
}

export async function nextReference<T>(fn: (attempt: number) => Promise<T>, attempts = 8): Promise<T> {
  let lastError: unknown
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await fn(attempt)
    } catch (e) {
      lastError = e
      if (!isTransientConflict(e)) throw e
    }
  }
  throw lastError
}

/**
 * Throw this inside db.$transaction to undo everything the transaction wrote
 * and still give the caller an ordinary answer. Returning a refusal is not
 * enough: Prisma commits a transaction whose callback returns normally, so a
 * payment created before the refusal would stay in the database.
 */
export class RolledBack<T> extends Error {
  constructor(readonly outcome: T) {
    super("The transaction was undone")
  }
}

/** Runs fn and turns a RolledBack into the outcome it carries. */
export async function undoable<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (e) {
    if (e instanceof RolledBack) return e.outcome as T
    throw e
  }
}
