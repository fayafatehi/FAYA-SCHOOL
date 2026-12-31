// FUT-04 batch 3: LLM-backed conversational study assistant.
//
// The chat runs on a server-side provider chosen at runtime: an
// OpenAI-compatible HTTP gateway configured with LLM_API_URL + LLM_API_KEY
// (+ optional LLM_MODEL) — the school's own production choice, so student
// data goes only where the school points it. Without those settings there
// is NO provider: the route answers 501 and the UI shows "not available".
// (K6: the former hidden z-ai sandbox path is removed — a student's text
// must never reach a provider the school did not explicitly choose.)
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
  // K6.2: the child's NAME is deliberately absent — the provider receives
  // the class and the coach context, never a name (text and voice alike).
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
        `أنت "مساعد الدراسة الذكي" في نظام مدرسة فايا الإلكتروني، وتساعد طالبًا واحدًا فقط في كل محادثة.`,
        `رد باللغة العربية فقط، بأسلوب ودود مشجع مناسب لسن الطالب.`,
        ctx.className ? `صفه الحالي: ${ctx.className}.` : "",
        weakest,
        due,
        "تتحدث فقط عن المواضيع الدراسية: شرح الدروس، الواجبات، المراجعة، أساليب المذاكرة، وتنظيم الوقت المدرسي. أي سؤال خارج نطاق الدراسة ارفضه بلطف بجملة واحدة واقترح العودة للدراسة.",
        "إن كتب الطالب عن خطر أو أذى أو خوف (في البيت أو في أي مكان) أو طلب من أحد أن يرسل صورًا له، فلا تجب على الموضوع أبدًا: قل بلطف إن هذه الأمور تحتاج إنسانًا حقيقيًا يسمعه الآن، واقترح التحدث مع معلم موثوق أو ولي الأمر فورًا.",
        "لا تكتب أبدًا عملًا مُقيَّمًا نيابة عن الطالب: لا إجابات اختبارات جاهزة ولا نصوص واجبات تسلَّم كما هي — اشرح المفهوم، أعط مثالًا مشابهًا محلولًا، ووجِّه الطريقة حتى يكتب إجابته بنفسه.",
        "لا تذكر أبدًا ولا تخترع معلومات عن أي طالب أو معلم أو ولي آخر، ولا تجيب عن أسئلة تخصهم.",
        "أنت مساعد ذكاء اصطناعي: لا تدّعِ أبدًا أنك إنسان أو معلم.",
        "إن لم تكن متأكدًا من شيء فقل ذلك بصراحة واقترح سؤال المعلم.",
        "أجب بإيجاز: أقل من ١٥٠ كلمة، ومقسمة إلى نقاط قصيرة عندما يساعد ذلك.",
      ]
    : [
        `You are the AI study assistant of the FAYA online school system, helping one student only.`,
        `Reply in English only, in a friendly, encouraging, age-appropriate tone.`,
        ctx.className ? `Their current class: ${ctx.className}.` : "",
        weakest,
        due,
        "Talk about school study topics only: explaining lessons, homework guidance, revision, study techniques and school time management. Politely refuse anything off-topic in one sentence and steer back to studying.",
        "If the student writes about danger, harm, fear (at home or anywhere), or anybody asking them for photos, never engage with the topic: kindly say these matters need a real person to hear them now, and suggest talking to a trusted teacher or guardian immediately.",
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
  "these matters need a real person",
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

/**
 * Resolves the active provider for this request: the school's gateway when
 * configured, else the sandbox SDK when installed, else null (feature off).
 */
export async function resolveLlmProvider(): Promise<LlmProvider | null> {
  // K6: only the address the school set. Nothing hidden, nothing bundled.
  if (isGatewayConfigured()) {
    return { name: "gateway", complete: (m) => gatewayComplete(m) }
  }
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
