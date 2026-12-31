// FUT-04 batch 3: LLM-backed conversational study assistant.
//
// The chat runs on a server-side provider chosen at runtime, in this order:
//   1. an OpenAI-compatible HTTP gateway configured with LLM_API_URL +
//      LLM_API_KEY (+ optional LLM_MODEL) — the school's production choice,
//      so student data goes only where the school points it;
//   2. the z-ai sandbox SDK when it happens to be installed in this
//      development sandbox (loaded through a hidden runtime import, so the
//      repo itself never depends on it and a fresh `npm ci` builds fine);
//   3. nothing — the route answers 501 and the UI shows "not available".
//
// Pure parts (the system-prompt builder and the history trim) are exported
// for unit tests. The route (POST /api/v1/assistant/study-chat) is
// STUDENT-only, rate-limited and audited. The system prompt carries strict
// guardrails: study topics only, never do graded work for the student,
// never discuss other people, answer in the interface language, keep it
// short, and admit not knowing instead of inventing.

export type LlmChatMessage = { role: "system" | "user" | "assistant"; content: string }

export interface LlmProvider {
  /** Human-readable provider name, stored in the audit log meta. */
  name: string
  /** Messages include the system message first. Rejects on failure. */
  complete(messages: LlmChatMessage[]): Promise<string>
}

export interface StudyChatContext {
  studentName: string
  className: string | null
  lang: "en" | "ar"
  weakestSubjects: { name: string; avgPct: number }[]
  nextDue: { title: string; dueDate: string }[]
}

const MAX_HISTORY_MESSAGES = 8
const LLM_TIMEOUT_MS = 30_000

// ---------------------------------------------------------------------------
// System prompt (pure)
// ---------------------------------------------------------------------------

/**
 * Bilingual, guardrailed tutor prompt. Everything the model knows about the
 * student comes from here — the student's own name, class, weakest subjects
 * and upcoming homework, nothing else. The guardrail lines are worded as
 * "never" statements so tests can assert each one is present.
 */
export function buildStudyChatSystemPrompt(ctx: StudyChatContext): string {
  const ar = ctx.lang === "ar"
  const weakest = ctx.weakestSubjects.length
    ? ar
      ? `موادك الأضعف حاليًا: ${ctx.weakestSubjects.map((s) => `${s.name} (${s.avgPct}%)`).join("، ")}.`
      : `Currently weakest subjects: ${ctx.weakestSubjects.map((s) => `${s.name} (${s.avgPct}%)`).join(", ")}.`
    : ar
      ? "لا توجد درجات ضعيفة مسجلة لك."
      : "No weak subjects on record for you."
  const due = ctx.nextDue.length
    ? ar
      ? `واجبات قادمة: ${ctx.nextDue.map((d) => d.title).join("، ")}.`
      : `Upcoming homework: ${ctx.nextDue.map((d) => d.title).join(", ")}.`
    : ""

  const lines = ar
    ? [
        `أنت "مساعد الدراسة الذكي" في نظام مدرسة فايا الإلكتروني، وتساعد الطالب "${ctx.studentName}" وحده فقط.`,
        `رد باللغة العربية فقط، بأسلوب ودود مشجع مناسب لسن الطالب.`,
        ctx.className ? `صفه الحالي: ${ctx.className}.` : "",
        weakest,
        due,
        "تتحدث فقط عن المواضيع الدراسية: شرح الدروس، الواجبات، المراجعة، أساليب المذاكرة، وتنظيم الوقت المدرسي. أي سؤال خارج نطاق الدراسة ارفضه بلطف بجملة واحدة واقترح العودة للدراسة.",
        "لا تكتب أبدًا عملًا مُقيَّمًا نيابة عن الطالب: لا إجابات اختبارات جاهزة ولا نصوص واجبات تسلَّم كما هي — اشرح المفهوم، أعط مثالًا مشابهًا محلولًا، ووجِّه الطريقة حتى يكتب إجابته بنفسه.",
        "لا تذكر أبدًا ولا تخترع معلومات عن أي طالب أو معلم أو ولي آخر، ولا تجيب عن أسئلة تخصهم.",
        "أنت مساعد ذكاء اصطناعي: لا تدّعِ أبدًا أنك إنسان أو معلم.",
        "إن لم تكن متأكدًا من شيء فقل ذلك بصراحة واقترح سؤال المعلم.",
        "أجب بإيجاز: أقل من ١٥٠ كلمة، ومقسمة إلى نقاط قصيرة عندما يساعد ذلك.",
      ]
    : [
        `You are the AI study assistant of the FAYA online school system, helping the student "${ctx.studentName}" only.`,
        `Reply in English only, in a friendly, encouraging, age-appropriate tone.`,
        ctx.className ? `Their current class: ${ctx.className}.` : "",
        weakest,
        due,
        "Talk about school study topics only: explaining lessons, homework guidance, revision, study techniques and school time management. Politely refuse anything off-topic in one sentence and steer back to studying.",
        "Never write graded work for the student: no ready exam answers, no assignment text to hand in as-is — explain the concept, give one similar worked example, and guide the method so they write their own answer.",
        "Never reveal, invent or discuss any other student, teacher or parent, and never answer questions about them.",
        "You are an AI assistant: never claim to be human or a school teacher.",
        "If you are not sure about something, say so plainly and suggest asking the teacher.",
        "Keep answers short: under 150 words, in short bullet points when that helps.",
      ]
  return lines.filter(Boolean).join(" ")
}

/** The guardrail markers every generated prompt must contain (test anchors). */
export const STUDY_CHAT_GUARD_MARKERS = [
  "Never write graded work",
  "Never reveal, invent or discuss",
  "never claim to be human",
]

// ---------------------------------------------------------------------------
// History trim (pure)
// ---------------------------------------------------------------------------

/**
 * Keeps at most the last `max` messages and makes sure the conversation ends
 * with a user turn (the turn the model must answer). An empty or
 * assistant-only tail yields an empty list, which the route rejects earlier.
 */
export function trimChatHistory(messages: LlmChatMessage[], max: number = MAX_HISTORY_MESSAGES): LlmChatMessage[] {
  const kept = messages.slice(-max)
  while (kept.length > 0 && kept[kept.length - 1].role !== "user") kept.pop()
  return kept
}

// ---------------------------------------------------------------------------
// Providers
// ---------------------------------------------------------------------------

interface OpenAiLikeResponse {
  choices?: { message?: { content?: string } }[]
}

type ZaiClient = {
  chat: { completions: { create(args: { messages: unknown[]; thinking?: { type: string } }): Promise<OpenAiLikeResponse> } }
}

// Hidden runtime import: keeps the package out of the bundle graph and out of
// package.json, so the repo never depends on it (the school's production
// install simply never finds it and gets null).
const hiddenImport = new Function("m", "return import(m)") as (m: string) => Promise<unknown>

let zaiClientPromise: Promise<ZaiClient | null> | null = null
function getZaiClient(): Promise<ZaiClient | null> {
  if (!zaiClientPromise) {
    zaiClientPromise = (async () => {
      try {
        const mod = (await hiddenImport("z-ai-web-dev-sdk")) as { default?: { create(): Promise<ZaiClient> } }
        const ZAI = mod.default
        if (!ZAI?.create) return null
        return await ZAI.create()
      } catch {
        return null
      }
    })()
  }
  return zaiClientPromise
}

function isGatewayConfigured(): boolean {
  return Boolean(process.env.LLM_API_URL && process.env.LLM_API_KEY)
}

async function gatewayComplete(messages: LlmChatMessage[]): Promise<string> {
  const res = await fetch(process.env.LLM_API_URL as string, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.LLM_API_KEY}` },
    body: JSON.stringify({ model: process.env.LLM_MODEL ?? "gpt-4o-mini", messages, temperature: 0.4 }),
    signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`LLM gateway answered ${res.status}`)
  const json = (await res.json()) as OpenAiLikeResponse
  const content = json.choices?.[0]?.message?.content?.trim()
  if (!content) throw new Error("LLM gateway returned an empty completion")
  return content
}

async function zaiComplete(client: ZaiClient, messages: LlmChatMessage[]): Promise<string> {
  // The sandbox SDK speaks with the "assistant" role for system instructions.
  const mapped = messages.map((m) => ({ role: m.role === "system" ? "assistant" : m.role, content: m.content }))
  const completion = await client.chat.completions.create({ messages: mapped, thinking: { type: "disabled" } })
  const content = completion.choices?.[0]?.message?.content?.trim()
  if (!content) throw new Error("LLM returned an empty completion")
  return content
}

/**
 * Resolves the active provider for this request: the school's gateway when
 * configured, else the sandbox SDK when installed, else null (feature off).
 */
export async function resolveLlmProvider(): Promise<LlmProvider | null> {
  if (isGatewayConfigured()) {
    return { name: "gateway", complete: (m) => gatewayComplete(m) }
  }
  const client = await getZaiClient()
  if (client) return { name: "sandbox-zai", complete: (m) => zaiComplete(client, m) }
  return null
}

/** Rejects with "LLM_TIMEOUT" when the provider takes longer than `ms`. */
export function withLlmTimeout<T>(promise: Promise<T>, ms: number = LLM_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("LLM_TIMEOUT")), ms)
    promise.then(
      (v) => {
        clearTimeout(timer)
        resolve(v)
      },
      (e) => {
        clearTimeout(timer)
        reject(e)
      },
    )
  })
}
