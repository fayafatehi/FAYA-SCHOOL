/**
 * Typed data hooks for portal resources: loading / refreshing / error / data
 * with a refresh action. Plain useState+useEffect (no react-query needed).
 * Batch 2 adds fees / absences / appointments / contacts resources; the
 * auth-shared ones (summary, messages) only fetch once authenticated.
 */
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { ApiError } from './api-client';
import { useAuth } from './auth-context';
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
  set: Dispatch<SetStateAction<T | null>>;
  refresh: () => Promise<void>;
};

function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  return new ApiError('UNKNOWN', error instanceof Error ? error.message : 'Unexpected error', 0);
}

type ResourceOptions = { enabled?: boolean };

function useResource<T>(fetcher: () => Promise<T>, options: ResourceOptions = {}): ResourceState<T> {
  const enabled = options.enabled ?? true;
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(
    async (mode: 'initial' | 'refresh') => {
      if (!enabled) return;
      if (mode === 'refresh') setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const result = await fetcher();
        if (!mounted.current) return;
        setData(result);
      } catch (err) {
        if (!mounted.current) return;
        setError(toApiError(err));
      } finally {
        if (mounted.current) {
          if (mode === 'refresh') setRefreshing(false);
          else setLoading(false);
        }
      }
    },
    [fetcher, enabled],
  );

  useEffect(() => {
    void load('initial');
  }, [load]);

  const refresh = useCallback(() => load('refresh'), [load]);

  return { data, loading, refreshing, error, set: setData, refresh };
}

/** True once the user is fully authenticated (session cookie + PARENT role). */
function useAuthedGate(): boolean {
  const { status } = useAuth();
  return status === 'authed';
}

export type SummaryResource = ResourceState<ParentSummary>;

/** GET /api/v1/portal/summary (parent dashboard payload; fetches when authed). */
export function useSummary(): SummaryResource {
  const enabled = useAuthedGate();
  return useResource(fetchSummary, { enabled });
}

export type NotificationsResource = ResourceState<NotificationsPage> & {
  items: NotificationItem[];
  unreadCount: number;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
};

/** GET /api/v1/notifications + PATCH read endpoints. */
export function useNotifications(): NotificationsResource {
  const state = useResource(fetchNotifications);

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
  const [box, setBox] = useState<MessageBox>('inbox');
  const fetcher = useCallback(() => fetchMessages(box), [box]);
  const state = useResource(fetcher, { enabled });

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
  const fetcher = useCallback(() => fetchFees(studentId ?? ''), [studentId]);
  return useResource(fetcher, { enabled: Boolean(studentId) });
}

export type AbsencesResource = ResourceState<AbsencesPayload>;

/** GET /api/v1/portal/absences — refetches when the child or window changes. */
export function useAbsences(studentId: string | null, months: number): AbsencesResource {
  const fetcher = useCallback(() => fetchAbsences(studentId ?? '', months), [studentId, months]);
  return useResource(fetcher, { enabled: Boolean(studentId) });
}

export type ContactsResource = ResourceState<MessageContact[]>;

/** GET /api/v1/messages/contacts — canMessage-allowed recipients. */
export function useContacts(options: ResourceOptions = {}): ContactsResource {
  return useResource(fetchContacts, options);
}

export type AppointmentsResource = ResourceState<AppointmentItem[]> & {
  /** id of the appointment an action (respond) is currently in flight for. */
  busyId: string | null;
  create: (input: AppointmentCreateInput) => Promise<void>;
  respond: (id: string, input: AppointmentRespondInput) => Promise<void>;
};

/** GET/POST/PATCH /api/v1/appointments — parent-side meetings. */
export function useAppointments(): AppointmentsResource {
  const state = useResource(fetchAppointments);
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
