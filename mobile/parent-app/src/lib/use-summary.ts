/**
 * Typed data hooks for portal resources: loading / refreshing / error / data
 * with a refresh action. Plain useState+useEffect (no react-query needed).
 * Batch 2 adds fees / absences / appointments / contacts resources; the
 * auth-shared ones (summary, messages) only fetch once authenticated.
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
  createAppointment,
  fetchAbsences,
  fetchAppointments,
  fetchContacts,
  fetchFees,
  fetchMessages,
  fetchNotifications,
  fetchSummary,
  markAllNotificationsRead,
  markMessageRead,
  markNotificationRead,
  respondToAppointment,
} from './portal';
import type {
  AppointmentCreateInput,
  AppointmentItem,
  AppointmentRespondInput,
  AbsencesPayload,
  FeesPayload,
  MessageContact,
  MessageItem,
  NotificationItem,
  NotificationsPage,
  ParentSummary,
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

  // Reload whenever the view key (person + child + months + box …) or the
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
  // flashed the old child's/person's figures under the new name. The view is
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

/** True once the user is fully authenticated (session cookie + PARENT role). */
function useAuthedGate(): boolean {
  const { status } = useAuth();
  return status === 'authed';
}

/** Stable identity of the signed-in person; null when signed out. */
function useUserId(): string | null {
  const { profile } = useAuth();
  return profile?.user?.id ?? profile?.user?.email ?? null;
}

export type SummaryResource = ResourceState<ParentSummary>;

/** GET /api/v1/portal/summary (parent dashboard payload; fetches when authed). */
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

// ------------------------------------------------------------------ batch 2

export type FeesResource = ResourceState<FeesPayload>;

/** GET /api/v1/portal/fees?studentId= — refetches when the selected child changes. */
export function useFees(studentId: string | null): FeesResource {
  const userId = useUserId();
  const authed = useAuthedGate();
  const fetcher = useCallback(() => fetchFees(studentId ?? ''), [studentId]);
  return useResource(fetcher, {
    enabled: Boolean(studentId) && authed,
    resourceKey: resourceKey('fees', userId, studentId),
  });
}

export type AbsencesResource = ResourceState<AbsencesPayload>;

/** GET /api/v1/portal/absences — refetches when the child or window changes. */
export function useAbsences(studentId: string | null, months: number): AbsencesResource {
  const userId = useUserId();
  const authed = useAuthedGate();
  const fetcher = useCallback(() => fetchAbsences(studentId ?? '', months), [studentId, months]);
  return useResource(fetcher, {
    enabled: Boolean(studentId) && authed,
    resourceKey: resourceKey('absences', userId, studentId, months),
  });
}

export type ContactsResource = ResourceState<MessageContact[]>;

/** GET /api/v1/messages/contacts — canMessage-allowed recipients. */
export function useContacts(options: ResourceOptions = {}): ContactsResource {
  const userId = useUserId();
  const authed = useAuthedGate();
  return useResource(fetchContacts, {
    ...options,
    enabled: (options.enabled ?? true) && authed,
    resourceKey: resourceKey('contacts', userId),
  });
}

export type AppointmentsResource = ResourceState<AppointmentItem[]> & {
  /** id of the appointment an action (respond) is currently in flight for. */
  busyId: string | null;
  create: (input: AppointmentCreateInput) => Promise<void>;
  respond: (id: string, input: AppointmentRespondInput) => Promise<void>;
};

/** GET/POST/PATCH /api/v1/appointments — parent-side meetings. */
export function useAppointments(): AppointmentsResource {
  const userId = useUserId();
  const authed = useAuthedGate();
  const state = useResource(fetchAppointments, { enabled: authed, resourceKey: resourceKey('appointments', userId) });
  const [busyId, setBusyId] = useState<string | null>(null);

  const create = useCallback(
    async (input: AppointmentCreateInput) => {
      await createAppointment(input);
      await state.refresh();
    },
    [state],
  );

  const respond = useCallback(
    async (id: string, input: AppointmentRespondInput) => {
      setBusyId(id);
      try {
        const updated = await respondToAppointment(id, input);
        state.set((prev) =>
          prev
            ? prev.map((appointment) =>
                appointment.id === id
                  ? {
                      ...appointment,
                      status: updated.status,
                      proposedAt: updated.proposedAt,
                      decidedAt: updated.decidedAt,
                      responseNote:
                        input.responseNote !== undefined
                          ? input.responseNote.length > 0
                            ? input.responseNote
                            : appointment.responseNote
                          : appointment.responseNote,
                    }
                  : appointment,
              )
            : prev,
        );
      } finally {
        setBusyId(null);
      }
    },
    [state],
  );

  return { ...state, busyId, create, respond };
}
