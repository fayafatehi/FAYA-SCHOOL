/**
 * Typed data hooks for portal resources: loading / refreshing / error / data
 * with a refresh action. Plain useState+useEffect (no react-query needed).
 * The auth-shared ones (summary, messages) only fetch once authenticated;
 * absences additionally gates on a linked student profile being present.
 */
import { useCallback, useEffect, useReducer, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { ApiError } from './api-client';
import { useAuth } from './auth-context';
import {
  initialResourceShape,
  reduceResource,
  resourceKey,
  type ResourceEvent,
  type ResourceShape,
  type ResourceUpdate,
} from './resource-core';
import {
  createMessage,
  fetchAbsences,
  fetchContacts,
  fetchCourseDetail,
  fetchCourses,
  fetchExamAttempt,
  fetchExamDetail,
  fetchExams,
  fetchHomework,
  fetchMessages,
  fetchNotifications,
  fetchReportCards,
  fetchSummary,
  markAllNotificationsRead,
  markMessageRead,
  markNotificationRead,
  saveExamAttempt,
  setLessonProgress,
  startExamAttempt,
  submitAssignment,
  submitExamAttempt,
  type HomeworkFilter,
} from './portal';
import type {
  AbsencesPayload,
  ComposeInput,
  CourseDetail,
  CourseSummary,
  ExamAttempt,
  ExamDetail,
  ExamListItem,
  ExamSubmitResult,
  HomeworkItem,
  MessageContact,
  MessageItem,
  NotificationItem,
  NotificationsPage,
  ReportCard,
  StudentSummary,
  SubmissionDraft,
} from './types';

export type ResourceState<T> = {
  data: T | null;
  loading: boolean;
  refreshing: boolean;
  error: ApiError | null;
  /** True when `data` is kept after a failed refresh of the same view. */
  stale: boolean;
  set: Dispatch<SetStateAction<T | null>>;
  refresh: () => Promise<void>;
};

function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  return new ApiError('UNKNOWN', error instanceof Error ? error.message : 'Unexpected error', 0);
}

type ResourceOptions = { enabled?: boolean; resourceKey?: string };

function useResource<T>(fetcher: () => Promise<T>, options: ResourceOptions = {}): ResourceState<T> {
  const enabled = options.enabled ?? true;
  const key = options.resourceKey ?? '';
  const [state, dispatch] = useReducer(
    reduceResource<T> as (previous: ResourceShape<T>, event: ResourceEvent<T>) => ResourceShape<T>,
    undefined,
    initialResourceShape<T>,
  );
  const mounted = useRef(true);
  const reqRef = useRef(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Reload whenever the view key (person + months + filter + id …) or the
  // auth gate changes. The reset throws away everything of the previous
  // view; the request token discards answers that arrive after the change.
  useEffect(() => {
    const reqId = reqRef.current + 1;
    reqRef.current = reqId;
    let cancelled = false;
    dispatch({ type: 'reset' });
    if (!enabled) {
      return () => {
        cancelled = true;
      };
    }
    dispatch({ type: 'loadStart', key, reqId, mode: 'initial' });
    void (async () => {
      try {
        const result = await fetcherRef.current();
        if (!mounted.current || cancelled) return;
        dispatch({ type: 'loadOk', key, reqId, data: result });
      } catch (err) {
        if (!mounted.current || cancelled) return;
        dispatch({ type: 'loadError', key, reqId, error: toApiError(err) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [key, enabled]);

  const refresh = useCallback(() => {
    const reqId = reqRef.current + 1;
    reqRef.current = reqId;
    dispatch({ type: 'loadStart', key, reqId, mode: 'refresh' });
    return (async () => {
      try {
        const result = await fetcherRef.current();
        dispatch({ type: 'loadOk', key, reqId, data: result });
      } catch (err) {
        dispatch({ type: 'loadError', key, reqId, error: toApiError(err) });
      }
    })();
  }, [key]);

  const set = useCallback((action: ResourceUpdate<T>) => {
    dispatch({ type: 'setData', action });
  }, []);

  // N2: the reset above runs in an effect — one render PASSES with the new
  // key while the state still holds the previous view's data, so the screen
  // flashed the old person's/child's figures under the new name. The view is
  // derived at render time instead: while the state still belongs to another
  // key, NOTHING of it is returned — the shape the effect is about to
  // produce (empty, loading) is what the screen sees at once.
  const view: ResourceShape<T> =
    state.key === key
      ? state
      : enabled
        ? { ...initialResourceShape<T>(), key, loading: true }
        : { ...initialResourceShape<T>(), key };

  return {
    data: view.data,
    loading: view.loading,
    refreshing: view.refreshing,
    error: view.error,
    stale: view.stale,
    set,
    refresh,
  };
}

/** True once the user is fully authenticated (session cookie + STUDENT role). */
function useAuthedGate(): boolean {
  const { status } = useAuth();
  return status === 'authed';
}

/** Stable identity of the signed-in person; null when signed out. */
function useUserId(): string | null {
  const { profile } = useAuth();
  return profile?.user?.id ?? profile?.user?.email ?? null;
}

export type SummaryResource = ResourceState<StudentSummary>;

/** GET /api/v1/portal/summary (student dashboard payload; fetches when authed). */
export function useSummary(): SummaryResource {
  const enabled = useAuthedGate();
  const userId = useUserId();
  return useResource(fetchSummary, { enabled, resourceKey: resourceKey('summary', userId) });
}

export type NotificationsResource = ResourceState<NotificationsPage> & {
  items: NotificationItem[];
  unreadCount: number;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
};

/** GET /api/v1/notifications + PATCH read endpoints. */
export function useNotifications(): NotificationsResource {
  const enabled = useAuthedGate();
  const userId = useUserId();
  const state = useResource(fetchNotifications, { enabled, resourceKey: resourceKey('notifications', userId) });

  const markRead = useCallback(
    async (id: string) => {
      await markNotificationRead(id);
      state.set((prev) => {
        if (!prev) return prev;
        const items = prev.items.map((item) =>
          item.id === id && item.readAt === null
            ? { ...item, readAt: new Date().toISOString() }
            : item,
        );
        const wasUnread = prev.items.some((item) => item.id === id && item.readAt === null);
        return {
          unreadCount: Math.max(0, prev.unreadCount - (wasUnread ? 1 : 0)),
          items,
        };
      });
    },
    [state],
  );

  const markAllRead = useCallback(async () => {
    await markAllNotificationsRead();
    state.set((prev) => {
      if (!prev) return prev;
      return {
        unreadCount: 0,
        items: prev.items.map((item) =>
          item.readAt === null ? { ...item, readAt: new Date().toISOString() } : item,
        ),
      };
    });
  }, [state]);

  const items = state.data?.items ?? [];
  const unreadCount = state.data?.unreadCount ?? 0;

  return { ...state, items, unreadCount, markRead, markAllRead };
}

export type MessageBox = 'inbox' | 'sent';

export type MessagesResource = ResourceState<MessageItem[]> & {
  box: MessageBox;
  setBox: (box: MessageBox) => void;
  markRead: (id: string) => Promise<void>;
};

/** GET /api/v1/messages?box=inbox|sent + PATCH /messages/[id] read marking. */
export function useMessages(): MessagesResource {
  const enabled = useAuthedGate();
  const userId = useUserId();
  const [box, setBox] = useState<MessageBox>('inbox');
  const fetcher = useCallback(() => fetchMessages(box), [box]);
  const state = useResource(fetcher, { enabled, resourceKey: resourceKey('messages', userId, box) });

  const markRead = useCallback(
    async (id: string) => {
      await markMessageRead(id);
      state.set((prev) =>
        prev
          ? prev.map((message) =>
              message.id === id && message.readAt === null
                ? { ...message, readAt: new Date().toISOString(), unread: false }
                : message,
            )
          : prev,
      );
    },
    [state],
  );

  return { ...state, box, setBox, markRead };
}

// ------------------------------------------------------------------ absences

export type AbsencesResource = ResourceState<AbsencesPayload>;

/**
 * GET /api/v1/portal/absences?months= — student self-view; refetches when the
 * window changes. Pass `enabled: false` while no student profile is linked
 * (the backend would otherwise answer 403 "No student profile linked").
 */
export function useAbsences(months: number, options: ResourceOptions = {}): AbsencesResource {
  const userId = useUserId();
  const authed = useAuthedGate();
  const fetcher = useCallback(() => fetchAbsences(months), [months]);
  return useResource(fetcher, {
    ...options,
    enabled: (options.enabled ?? true) && authed,
    resourceKey: resourceKey('absences', userId, months),
  });
}

// ------------------------------------------------------------------ contacts

export type ContactsResource = ResourceState<MessageContact[]>;

/** GET /api/v1/messages/contacts — canMessage-allowed recipients (teachers). */
export function useContacts(options: ResourceOptions = {}): ContactsResource {
  const userId = useUserId();
  const authed = useAuthedGate();
  return useResource(fetchContacts, {
    ...options,
    enabled: (options.enabled ?? true) && authed,
    resourceKey: resourceKey('contacts', userId),
  });
}

// ------------------------------------------------------------------- compose

/** POST /api/v1/messages — sends through the canMessage policy (throws ApiError). */
export async function sendMessage(input: ComposeInput): Promise<{ id: string }> {
  return createMessage(input);
}

// ------------------------------------------------------------------ homework

export type HomeworkResource = ResourceState<HomeworkItem[]> & {
  filter: HomeworkFilter;
  setFilter: (filter: HomeworkFilter) => void;
};

/** GET /api/v1/assignments (upcoming=1 | all) — refetches when the filter changes. */
export function useHomework(): HomeworkResource {
  const enabled = useAuthedGate();
  const userId = useUserId();
  const [filter, setFilter] = useState<HomeworkFilter>('upcoming');
  const fetcher = useCallback(() => fetchHomework(filter), [filter]);
  const state = useResource(fetcher, { enabled, resourceKey: resourceKey('homework', userId, filter) });
  return { ...state, filter, setFilter };
}

/**
 * POST /api/v1/assignments/{id}/submissions — throws ApiError for the screen
 * (422 validation / 403 / closed assignment are rendered inline there).
 */
export async function submitHomework(id: string, draft: SubmissionDraft) {
  return submitAssignment(id, draft);
}

export type HomeworkDetailResource = {
  item: HomeworkItem | null;
  loading: boolean;
  refreshing: boolean;
  error: ApiError | null;
  /** True when `item` is kept after a failed refresh of the same view. */
  stale: boolean;
  notFound: boolean;
  refresh: () => Promise<void>;
};

/**
 * Homework detail data: the backend has NO GET /assignments/{id} route, so the
 * detail screen resolves the assignment from the STUDENT-scoped list (unfiltered
 * `all` — past-due assignments must stay reachable) and finds the row by id.
 */
export function useHomeworkDetail(id: string, options: ResourceOptions = {}): HomeworkDetailResource {
  const authed = useAuthedGate();
  const userId = useUserId();
  const fetcher = useCallback(async () => {
    const items = await fetchHomework('all');
    return items.find((item) => item.id === id) ?? null;
  }, [id]);
  const state = useResource(fetcher, {
    ...options,
    enabled: (options.enabled ?? true) && authed && id.length > 0,
    resourceKey: resourceKey('homework-detail', userId, id),
  });
  const notFound = !state.loading && !state.error && state.data === null;
  return {
    item: state.data,
    loading: state.loading,
    refreshing: state.refreshing,
    error: state.error,
    stale: state.stale,
    notFound,
    refresh: state.refresh,
  };
}

// ------------------------------------------------------------------- courses

export type CoursesResource = ResourceState<CourseSummary[]>;

/** GET /api/v1/courses — published, scoped to the student's class (+ school-wide). */
export function useCourses(options: ResourceOptions = {}): CoursesResource {
  const authed = useAuthedGate();
  const userId = useUserId();
  return useResource(fetchCourses, {
    ...options,
    enabled: (options.enabled ?? true) && authed,
    resourceKey: resourceKey('courses', userId),
  });
}

export type CourseDetailResource = ResourceState<CourseDetail>;

/** GET /api/v1/courses/{id} — lessons + completion flags for the progress bar. */
export function useCourseDetail(id: string, options: ResourceOptions = {}): CourseDetailResource {
  const authed = useAuthedGate();
  const userId = useUserId();
  const fetcher = useCallback(() => fetchCourseDetail(id), [id]);
  return useResource(fetcher, {
    ...options,
    enabled: (options.enabled ?? true) && authed && id.length > 0,
    resourceKey: resourceKey('course-detail', userId, id),
  });
}

/**
 * POST /api/v1/lessons/{id}/progress — throws ApiError so the lesson screen
 * can roll back its optimistic completion state and show a localized error.
 */
export async function updateLessonProgress(lessonId: string, completed: boolean) {
  return setLessonProgress(lessonId, completed);
}

// ---------------------------------------------------------------- exams (2b)

export type ExamsResource = ResourceState<ExamListItem[]>;

/** GET /api/v1/exams — STUDENT scope (own class only, no DRAFT). */
export function useExams(options: ResourceOptions = {}): ExamsResource {
  const authed = useAuthedGate();
  const userId = useUserId();
  return useResource(fetchExams, {
    ...options,
    enabled: (options.enabled ?? true) && authed,
    resourceKey: resourceKey('exams', userId),
  });
}

export type ExamDetailResource = ResourceState<ExamDetail>;

/** GET /api/v1/exams/{id} — meta + own results + bestScore + activeAttempt. */
export function useExamDetail(id: string, options: ResourceOptions = {}): ExamDetailResource {
  const authed = useAuthedGate();
  const userId = useUserId();
  const fetcher = useCallback(() => fetchExamDetail(id), [id]);
  return useResource(fetcher, {
    ...options,
    enabled: (options.enabled ?? true) && authed && id.length > 0,
    resourceKey: resourceKey('exam-detail', userId, id),
  });
}

/** POST /api/v1/exams/{id}/attempt — throws ApiError (EXAM_NOT_OPEN etc.). */
export async function beginExamAttempt(id: string): Promise<ExamAttempt> {
  return startExamAttempt(id);
}

/** GET /api/v1/exams/{id}/attempt — resume an ATTEMPT_ACTIVE 409. */
export async function resumeExamAttempt(id: string): Promise<ExamAttempt> {
  return fetchExamAttempt(id);
}

/** PATCH /api/v1/exams/{id}/attempt — autosave (throws EXAM_TIME_EXPIRED past the grace). */
export async function patchExamAttempt(
  id: string,
  answers: Record<string, string>,
): Promise<{ saved: boolean; savedCount: number }> {
  return saveExamAttempt(id, answers);
}

/** POST /api/v1/exams/{id}/attempt/submit with ALL answers — throws ApiError. */
export async function finalizeExamAttempt(
  id: string,
  answers: Record<string, string>,
): Promise<ExamSubmitResult> {
  return submitExamAttempt(id, answers);
}

// --------------------------------------------------------- report cards (2b)

export type ReportCardsResource = ResourceState<ReportCard[]>;

/** GET /api/v1/report-cards — published-only, the session's own student. */
export function useReportCards(options: ResourceOptions = {}): ReportCardsResource {
  const authed = useAuthedGate();
  const userId = useUserId();
  return useResource(fetchReportCards, {
    ...options,
    enabled: (options.enabled ?? true) && authed,
    resourceKey: resourceKey('report-cards', userId),
  });
}
