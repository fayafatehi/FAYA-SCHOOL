/**
 * Portal API functions (batch-1 + batch-2 endpoints wired into screens).
 * Endpoint methods follow the real backend routes:
 * - PATCH /notifications/{id}/read and PATCH /notifications/read-all
 * - GET /portal/fees, GET /portal/absences
 * - GET/POST/PATCH /appointments
 * - POST /messages (compose)
 */
import { apiFetch } from './api-client';
import {
  asRecord,
  extractList,
  normalizeAbsences,
  normalizeAppointment,
  normalizeContact,
  normalizeFees,
  normalizeMessage,
  normalizeNotificationsPage,
  normalizeSummary,
} from './normalize';
import type {
  AbsencesPayload,
  AppointmentCreateInput,
  AppointmentItem,
  AppointmentRespondInput,
  ComposeInput,
  FeesPayload,
  MessageContact,
  MessageItem,
  NotificationsPage,
  ParentSummary,
} from './types';

export async function fetchSummary(): Promise<ParentSummary> {
  return normalizeSummary(await apiFetch<unknown>('/api/v1/portal/summary?as=parent'));
}

export async function fetchNotifications(): Promise<NotificationsPage> {
  return normalizeNotificationsPage(await apiFetch<unknown>('/api/v1/notifications'));
}

export async function markNotificationRead(
  id: string,
): Promise<{ id: string; readAt: string | null }> {
  return apiFetch<{ id: string; readAt: string | null }>(
    `/api/v1/notifications/${encodeURIComponent(id)}/read`,
    { method: 'PATCH' },
  );
}

export async function markAllNotificationsRead(): Promise<{ updated: number }> {
  return apiFetch<{ updated: number }>('/api/v1/notifications/read-all', { method: 'PATCH' });
}

export async function fetchMessages(box: 'inbox' | 'sent' = 'inbox'): Promise<MessageItem[]> {
  const data = await apiFetch<unknown>(`/api/v1/messages?box=${box}`);
  return extractList(asRecord(data) ?? data, ['items']).map(normalizeMessage);
}

/** PATCH /api/v1/messages/[id] with body { action: "read" } (recipient only). */
export async function markMessageRead(id: string): Promise<{ readAt: string | null }> {
  return apiFetch<{ readAt: string | null }>(`/api/v1/messages/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: { action: 'read' },
  });
}

export async function fetchContacts(): Promise<MessageContact[]> {
  const data = await apiFetch<unknown>('/api/v1/messages/contacts?as=parent');
  return extractList(asRecord(data) ?? data, ['items']).map(normalizeContact);
}

// ------------------------------------------------------- batch 2: fees

/** GET /api/v1/portal/fees?studentId= — studentId must be a child of the parent (403 otherwise). */
export async function fetchFees(studentId: string): Promise<FeesPayload> {
  return normalizeFees(
    await apiFetch<unknown>(`/api/v1/portal/fees?studentId=${encodeURIComponent(studentId)}`),
  );
}

// ---------------------------------------------------- batch 2: absences

/** GET /api/v1/portal/absences?studentId=&months= — months clamped server-side to 1-12. */
export async function fetchAbsences(studentId: string, months: number): Promise<AbsencesPayload> {
  const safeMonths = Math.min(12, Math.max(1, Math.round(months)));
  return normalizeAbsences(
    await apiFetch<unknown>(
      `/api/v1/portal/absences?studentId=${encodeURIComponent(studentId)}&months=${safeMonths}`,
    ),
  );
}

// -------------------------------------------------- batch 2: appointments

/** GET /api/v1/appointments — the parent's appointment list. */
export async function fetchAppointments(): Promise<AppointmentItem[]> {
  const data = await apiFetch<unknown>('/api/v1/appointments');
  return extractList(asRecord(data) ?? data, ['items']).map(normalizeAppointment);
}

/** POST /api/v1/appointments — PARENT only; returns 201 { id }. */
export async function createAppointment(
  input: AppointmentCreateInput,
): Promise<{ id: string }> {
  return apiFetch<{ id: string }>('/api/v1/appointments', { method: 'POST', body: input });
}

/**
 * PATCH /api/v1/appointments/[id] — parent-allowed transitions are
 * RESCHEDULED → APPROVED | DECLINED (server rejects everything else with 403).
 */
export async function respondToAppointment(
  id: string,
  input: AppointmentRespondInput,
): Promise<{ id: string; status: string; proposedAt: string | null; decidedAt: string | null }> {
  return apiFetch<{
    id: string;
    status: string;
    proposedAt: string | null;
    decidedAt: string | null;
  }>(`/api/v1/appointments/${encodeURIComponent(id)}`, { method: 'PATCH', body: input });
}

// -------------------------------------------------- batch 2: message compose

/** POST /api/v1/messages — recipients restricted by the canMessage policy. */
export async function createMessage(input: ComposeInput): Promise<{ id: string }> {
  return apiFetch<{ id: string }>('/api/v1/messages', { method: 'POST', body: input });
}
