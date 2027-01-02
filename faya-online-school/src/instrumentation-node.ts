import { authSecretHelp, authSecretProblem } from "@/lib/auth/secret"

export function checkSettings() {
  const problem = authSecretProblem(process.env.AUTH_SECRET)
  if (!problem) return
  console.error(`\n${authSecretHelp(problem)}\n`)
  process.exit(1)
}

// U2: the outbox sender runs once a minute for the life of the server. The
// claim is a guarded updateMany, so two servers at the same time are fine —
// each row goes to exactly one of them. Never during a build or a test
// (kickOutbox no-ops there too).
let outboxTimer: ReturnType<typeof setInterval> | undefined

export function startOutboxSender() {
  if (outboxTimer) return
  outboxTimer = setInterval(() => {
    void (async () => {
      try {
        const { kickOutbox } = await import("@/lib/outbox")
        const r = await kickOutbox()
        if (r.claimed > 0) console.log(`[outbox] claimed ${r.claimed}: sent ${r.sent}, simulated ${r.simulated}, failed ${r.failed}, unknown ${r.unknown}, cancelled ${r.cancelled}`)
      } catch (e) {
        console.error("[outbox] pass failed:", e instanceof Error ? e.message : e)
      }
    })()
  }, 60_000)
  // Never keep the process alive just for the sender.
  if (typeof outboxTimer.unref === "function") outboxTimer.unref()
}
