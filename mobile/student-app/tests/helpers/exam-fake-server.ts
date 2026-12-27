/**
 * Stand-in server for the exam screen tests (N1): a fetch replacement that
 * keeps state PER STUDENT, exactly the behaviour the shared-phone faults need.
 * - attempts: one IN_PROGRESS attempt per student, each with its own
 *   attemptId (like the real server: exam route line "attemptId: active.id")
 * - PATCH records answers and appends to patchLog; POST submit appends to
 *   submitLog
 * - offline / 404 submit / 401 session-end / server-side answer edits are
 *   switchable per student so tests can stage every fault
 */

const QUESTIONS = [
  {
    id: 'q1',
    type: 'MCQ',
    text: 'Choose one option',
    textAr: 'اختر خيارًا واحدًا',
    options: ['A', 'B', 'C', 'D'],
    points: 1,
  },
  {
    id: 'q2',
    type: 'ESSAY',
    text: 'Write your answer',
    textAr: 'اكتب إجابتك',
    options: null,
    points: 1,
  },
];

/** 'held' and a held save answer only when the test lets them fail or go on. */
export type SubmitBehavior = 'ok' | 'network' | 'held' | '404' | '409';

type StudentRecord = {
  token: string;
  userId: string;
  email: string;
  attempt: {
    active: boolean;
    attemptId: string;
    attemptNo: number;
    submitted: boolean;
    answers: Record<string, string>;
  };
  patchLog: Array<Record<string, string>>;
  submitLog: Array<Record<string, string>>;
  submitQueue: SubmitBehavior[];
  patchOffline: boolean;
  patchHeld: boolean;
  patchAnswerLost: boolean;
  authExpired: boolean;
  hideAttemptId: boolean;
};

function makeStudent(token: string, userId: string, email: string, attemptId: string): StudentRecord {
  return {
    token,
    userId,
    email,
    attempt: { active: false, attemptId, attemptNo: 0, submitted: false, answers: {} },
    patchLog: [],
    submitLog: [],
    submitQueue: [],
    patchOffline: false,
    patchHeld: false,
    patchAnswerLost: false,
    authExpired: false,
    hideAttemptId: false,
  };
}

/** Requests on a slow connection, waiting for the test. */
let held: Array<() => void> = [];

function hold(): Promise<'network'> {
  return new Promise((resolve) => held.push(() => resolve('network')));
}

const students = new Map<string, StudentRecord>();
const byToken = new Map<string, StudentRecord>();

function resetStudents(): void {
  students.clear();
  held = [];
  byToken.clear();
  for (const spec of [
    { email: 'student-one@example.com', token: 'token-one', userId: 'user-1', attemptId: 'attempt-1' },
    { email: 'student-two@example.com', token: 'token-two', userId: 'user-2', attemptId: 'attempt-1' },
  ]) {
    const record = makeStudent(spec.token, spec.userId, spec.email, spec.attemptId);
    students.set(spec.email, record);
    byToken.set(spec.token, record);
  }
}

function attemptPayload(student: StudentRecord) {
  return {
    active: student.attempt.active,
    // The real server sends attemptId from GET and POST (attempt route line
    // 104); hideAttemptId simulates a payload without one.
    attemptId:
      student.attempt.active && !student.hideAttemptId ? student.attempt.attemptId : undefined,
    attemptNo: student.attempt.attemptNo,
    startedAt: student.attempt.active ? '2026-12-26T09:00:00Z' : null,
    remainingSeconds: student.attempt.active ? 1200 : 0,
    serverTime: '2026-12-26T09:05:00Z',
    durationMin: 20,
    questions: QUESTIONS,
    answers: student.attempt.active ? { ...student.attempt.answers } : {},
  };
}

function envelope(status: number, data: unknown): Record<string, unknown> {
  return { status, payload: { ok: true, data } };
}

function errorEnvelope(status: number, code: string, message: string): Record<string, unknown> {
  return { status, payload: { ok: false, error: { code, message } } };
}

function makeResponse(status: number, payload: unknown, setCookie?: string) {
  const text = JSON.stringify(payload);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get(name: string): string | null {
        if (name.toLowerCase() === 'set-cookie') return setCookie ?? null;
        return null;
      },
    },
    text: async () => text,
  };
}

function networkFailure(): Promise<never> {
  return Promise.reject(new TypeError('Network request failed'));
}

function cookieToken(init?: RequestInit): string | null {
  const headers = (init?.headers ?? {}) as Record<string, string>;
  const raw = headers.Cookie ?? headers.cookie ?? '';
  const match = /(?:^|;\s*)faya_session=([^;]+)/.exec(raw);
  return match ? decodeURIComponent(match[1]) : null;
}

async function handle(pathname: string, method: string, body: Record<string, unknown>, init?: RequestInit): Promise<Record<string, unknown> | 'network'> {
  // ---- auth ------------------------------------------------------------
  if (pathname === '/api/v1/auth/login' && method === 'POST') {
    const email = String(body.email ?? '');
    const student = students.get(email);
    if (!student) return errorEnvelope(401, 'BAD_CREDENTIALS', 'Wrong email or password');
    student.authExpired = false; // a fresh sign-in re-authenticates the person
    return { ...envelope(200, { mfaRequired: false }), setCookie: `faya_session=${student.token}; Path=/; HttpOnly; SameSite=Lax` };
  }
  if (pathname === '/api/v1/auth/logout' && method === 'POST') {
    return envelope(200, { signedOut: true });
  }

  const token = cookieToken(init);
  const student = token ? byToken.get(token) : null;
  if (!student || student.authExpired) {
    // With a cookie attached the server would answer 401; without one the
    // request cannot be authenticated either.
    return errorEnvelope(401, 'UNAUTHENTICATED', 'Sign in first');
  }

  // ---- portal ----------------------------------------------------------
  if (pathname === '/api/v1/auth/me' && method === 'GET') {
    return envelope(200, {
      user: { id: student.userId, email: student.email, name: student.email.split('@')[0] },
      roles: ['STUDENT'],
    });
  }
  if (/^\/api\/v1\/exams\/[^/]+$/.test(pathname) && method === 'GET') {
    return envelope(200, {
      id: pathname.split('/').pop(),
      title: 'Midterm exam',
      titleAr: 'امتحان منتصف الفصل',
      status: 'PUBLISHED',
      examDate: '2026-12-26T09:00:00Z',
      durationMin: 20,
      totalScore: 2,
      questionCount: QUESTIONS.length,
      maxAttempts: 2,
      attemptsUsed: student.attempt.attemptNo,
      results: [],
      bestScore: null,
      activeAttempt: null,
      subject: { name: 'Science', nameAr: 'علوم' },
    });
  }
  if (/^\/api\/v1\/exams\/[^/]+\/attempt$/.test(pathname)) {
    if (method === 'POST') {
      if (student.attempt.active && !student.attempt.submitted) {
        return errorEnvelope(409, 'ATTEMPT_ACTIVE', 'An attempt is already in progress');
      }
      student.attempt.active = true;
      student.attempt.submitted = false;
      student.attempt.attemptNo = Math.max(1, student.attempt.attemptNo);
      return envelope(200, attemptPayload(student));
    }
    if (method === 'GET') {
      return envelope(200, attemptPayload(student));
    }
    if (method === 'PATCH') {
      if (student.patchOffline) return 'network';
      if (student.patchHeld) return hold();
      const answers = (body.answers ?? {}) as Record<string, string>;
      student.attempt.answers = { ...student.attempt.answers, ...answers };
      student.patchLog.push({ ...answers });
      if (student.patchAnswerLost) return 'network';
      return envelope(200, { saved: true, savedCount: Object.keys(answers).length });
    }
  }
  if (/^\/api\/v1\/exams\/[^/]+\/attempt\/submit$/.test(pathname) && method === 'POST') {
    const behavior = student.submitQueue.shift() ?? 'ok';
    if (behavior === 'network') return 'network';
    if (behavior === 'held') return hold();
    if (behavior === '404') {
      return errorEnvelope(404, 'NOT_FOUND', 'No attempt in progress');
    }
    if (behavior === '409') {
      return errorEnvelope(409, 'EXAM_TIME_EXPIRED', 'The exam time is over');
    }
    const answers = (body.answers ?? {}) as Record<string, string>;
    student.submitLog.push({ ...answers });
    student.attempt.active = false;
    student.attempt.submitted = true;
    return envelope(200, {
      submitted: true,
      attemptNo: student.attempt.attemptNo,
      status: 'SUBMITTED',
      objectiveScore: 0,
      objectiveMax: 2,
      manualMax: 0,
      score: null,
      grade: null,
    });
  }
  return errorEnvelope(404, 'NOT_FOUND', 'Unknown route');
}

export const fakeServer = {
  calls: [] as Array<{ method: string; pathname: string }>,

  reset(): void {
    resetStudents();
    this.calls = [];
  },

  install(): void {
    const impl = async (request: unknown, init?: RequestInit) => {
      const url = typeof request === 'string' ? request : (request as { url: string }).url;
      const method = (init?.method ?? 'GET').toUpperCase();
      let body: Record<string, unknown> = {};
      if (typeof init?.body === 'string' && init.body.length > 0) {
        try {
          body = JSON.parse(init.body) as Record<string, unknown>;
        } catch {
          body = {};
        }
      }
      let pathname = url;
      try {
        pathname = new URL(url).pathname;
      } catch {
        // relative URL — use as-is
      }
      this.calls.push({ method, pathname });
      const result = await handle(pathname, method, body, init);
      if (result === 'network') return networkFailure();
      const { status, payload, ...rest } = result as { status: number; payload: unknown; setCookie?: string };
      return makeResponse(status, payload, rest.setCookie);
    };
    (globalThis as { fetch: unknown }).fetch = jest.fn(impl) as unknown as typeof fetch;
  },

  student(email: string): StudentRecord {
    const student = students.get(email);
    if (!student) throw new Error(`Unknown fake student ${email}`);
    return student;
  },

  /** The website changed the saved answer (another device saved 'C'). */
  changeAnswersOnServer(email: string, answers: Record<string, string>): void {
    const student = this.student(email);
    student.attempt.answers = { ...student.attempt.answers, ...answers };
  },

  setPatchOffline(email: string, offline: boolean): void {
    this.student(email).patchOffline = offline;
  },

  /** Saves wait on a slow connection until failHeldRequests(). */
  holdPatches(email: string): void {
    this.student(email).patchHeld = true;
  },

  /** Saves arrive, but the phone never hears so. */
  losePatchAnswers(email: string, lost: boolean): void {
    this.student(email).patchAnswerLost = lost;
  },

  /** The slow connection gives up: every waiting request fails. */
  failHeldRequests(): void {
    for (const fail of held.splice(0)) fail();
  },

  queueSubmit(email: string, behavior: SubmitBehavior): void {
    this.student(email).submitQueue.push(behavior);
  },

  /** The session died on the server: every authed request answers 401. */
  expireSession(email: string): void {
    this.student(email).authExpired = true;
  },

  /** The attempt finished elsewhere: GET attempt answers active:false. */
  completeAttempt(email: string): void {
    this.student(email).attempt.active = false;
    this.student(email).attempt.submitted = true;
  },

  /** The server stops sending attemptId (payloads like the old app assumed). */
  hideAttemptId(email: string): void {
    this.student(email).hideAttemptId = true;
  },

  getCalls(method: string, suffix: string): Array<{ method: string; pathname: string }> {
    return this.calls.filter((call) => call.method === method && call.pathname.endsWith(suffix));
  },

  patchLog(email: string): Array<Record<string, string>> {
    return this.student(email).patchLog;
  },

  submitLog(email: string): Array<Record<string, string>> {
    return this.student(email).submitLog;
  },

  serverAnswers(email: string): Record<string, string> {
    return { ...this.student(email).attempt.answers };
  },

  attemptActive(email: string): boolean {
    return this.student(email).attempt.active;
  },
};
