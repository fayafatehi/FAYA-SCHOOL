/**
 * Appointments (stack screen): the parent's meeting requests with teachers.
 * - GET /api/v1/appointments → list with localized status badges
 * - POST /api/v1/appointments → "Book a meeting" form (teacher picker from
 *   /messages/contacts (role TEACHER), optional child, future date-time via
 *   @react-native-community/datetimepicker, reason 1-500 with counter)
 * - PATCH /api/v1/appointments/{id} → parent transition guard: ONLY
 *   RESCHEDULED items expose APPROVE / DECLINE (with confirm dialog; decline
 *   takes an optional note ≤ 300 chars). Everything else is read-only.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import RNDateTimePicker, {
  DateTimePickerAndroid,
  type DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { useT } from '@/i18n';
import { useChildSelection } from '@/lib/app-providers';
import { useAppointments, useContacts } from '@/lib/use-summary';
import { apiErrorText } from '@/lib/errors';
import { rowDir, textDir } from '@/lib/rtl';
import { formatDateTime, initialsOf, localizedText } from '@/lib/summary-utils';
import {
  APPOINTMENT_REASON_MAX,
  APPOINTMENT_RESPONSE_NOTE_MAX,
  appointmentStatusKey,
  appointmentStatusTone,
  clampResponseNote,
  parentActionsFor,
  validateAppointmentForm,
  type AppointmentFormErrors,
} from '@/lib/appointments-utils';
import type { AppointmentCreateInput, AppointmentItem } from '@/lib/types';
import {
  Avatar,
  BackHeader,
  Card,
  EmptyState,
  ErrorBanner,
  ErrorState,
  StaleNotice,
  Field,
  Input,
  Pill,
  PrimaryButton,
  Screen,
  Skeleton,
} from '@/components/ui';
import { Redirect } from 'expo-router';
import { useAuth } from '@/lib/auth-context';
import { theme } from '@/theme';

export default function AppointmentsScreen() {
  const { t, locale, isRTL } = useT();
  const appointments = useAppointments();
  const { status } = useAuth();
  const childSelection = useChildSelection();

  const [bookVisible, setBookVisible] = useState(false);
  const [bookedSuccess, setBookedSuccess] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [declineTarget, setDeclineTarget] = useState<AppointmentItem | null>(null);
  const successTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (successTimer.current) clearTimeout(successTimer.current);
    };
  }, []);

  const showBookedSuccess = useCallback(() => {
    setBookedSuccess(true);
    if (successTimer.current) clearTimeout(successTimer.current);
    successTimer.current = setTimeout(() => setBookedSuccess(false), 5000);
  }, []);

  const respond = useCallback(
    async (id: string, input: { status: 'APPROVED' | 'DECLINED'; responseNote?: string }) => {
      try {
        await appointments.respond(id, input);
        setActionError(null);
      } catch (error) {
        setActionError(apiErrorText(error, t));
      }
    },
    [appointments, t],
  );

  const confirmApprove = useCallback(
    (appointment: AppointmentItem) => {
      Alert.alert(
        t('appointments.approveTitle'),
        t('appointments.approveBody'),
        [
          { text: t('common.cancel'), style: 'cancel' },
          {
            text: t('appointments.approve'),
            onPress: () => void respond(appointment.id, { status: 'APPROVED' }),
          },
        ],
        { cancelable: true },
      );
    },
    [respond, t],
  );

  // M4/N2: end the session on every screen — a dead session goes back to
  // sign-in instead of staying open with errors. The guards sit BELOW the
  // last hook of the screen (the student app's pattern): standing above
  // useChildSelection/useState/useRef/useEffect they threw "Rendered fewer
  // hooks than expected" the moment the session ended.
  if (status === 'anon') return <Redirect href="/login" />;
  if (status === 'pendingMfa') return <Redirect href="/mfa" />;
  if (status === 'notParent') return <Redirect href="/not-parent" />;

  const items = appointments.data ?? [];
  const isEmpty = items.length === 0;

  return (
    <Screen>
      <BackHeader
        title={t('appointments.title')}
        action={
          <PrimaryButton
            title={t('appointments.book')}
            onPress={() => setBookVisible(true)}
          />
        }
      />

      {bookedSuccess ? (
        <View style={styles.bannerWrap}>
          <Card style={styles.successCard}>
            <Text style={[styles.successText, textDir(isRTL)]}>{t('appointments.success')}</Text>
          </Card>
        </View>
      ) : null}

      {actionError ? (
        <View style={styles.bannerWrap}>
          <ErrorBanner message={actionError} onClose={() => setActionError(null)} />
        </View>
      ) : null}

      {appointments.loading && isEmpty ? (
        <View style={styles.listContent}>
          <Skeleton height={150} width="100%" radius={theme.radius.card} />
          <Skeleton height={150} width="100%" radius={theme.radius.card} />
        </View>
      ) : appointments.error && isEmpty ? (
        <ErrorState
          message={apiErrorText(appointments.error, t)}
          onRetry={() => void appointments.refresh()}
        />
      ) : (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={appointments.refreshing}
              onRefresh={() => void appointments.refresh()}
              tintColor={theme.colors.primary}
              colors={[theme.colors.primary, theme.colors.accent]}
            />
          }
        >
          {appointments.stale ? <StaleNotice /> : null}
          {items.map((appointment) => (
            <AppointmentCard
              key={appointment.id}
              appointment={appointment}
              locale={locale}
              isRTL={isRTL}
              busy={appointments.busyId === appointment.id}
              onApprove={() => confirmApprove(appointment)}
              onDecline={() => setDeclineTarget(appointment)}
            />
          ))}
          {isEmpty ? (
            <EmptyState
              icon="users"
              title={t('appointments.empty')}
              hint={t('appointments.emptyHint')}
            />
          ) : null}
        </ScrollView>
      )}

      <BookMeetingModal
        visible={bookVisible}
        onClose={() => setBookVisible(false)}
        onSuccess={() => {
          setBookVisible(false);
          showBookedSuccess();
        }}
        create={async (input) => {
          await appointments.create(input);
        }}
        childSelection={childSelection}
      />

      <DeclineModal
        appointment={declineTarget}
        busy={declineTarget ? appointments.busyId === declineTarget.id : false}
        onClose={() => setDeclineTarget(null)}
        onConfirm={(appointment, note) => {
          void respond(appointment.id, { status: 'DECLINED', responseNote: note });
          setDeclineTarget(null);
        }}
      />
    </Screen>
  );
}

// ------------------------------------------------------------ list cards

function AppointmentCard({
  appointment,
  locale,
  isRTL,
  busy,
  onApprove,
  onDecline,
}: {
  appointment: AppointmentItem;
  locale: 'en' | 'ar';
  isRTL: boolean;
  busy: boolean;
  onApprove: () => void;
  onDecline: () => void;
}) {
  const { t } = useT();
  const statusKey = appointmentStatusKey(appointment.status);
  const statusLabel = statusKey ? t(statusKey) : appointment.status || '—';
  const teacherName = localizedText(appointment.teacher.fullName, appointment.teacher.fullNameAr, locale);
  const studentName = appointment.student
    ? localizedText(appointment.student.fullName, appointment.student.fullNameAr, locale)
    : null;
  const actions = parentActionsFor(appointment.status);

  return (
    <Card>
      <View style={[rowDir(isRTL), styles.cardTopRow]}>
        <Avatar initials={initialsOf(teacherName)} size={40} />
        <View style={styles.cardBody}>
          <View style={[rowDir(isRTL), styles.cardTitleRow]}>
            <Text numberOfLines={1} style={[styles.cardTitle, textDir(isRTL)]}>
              {teacherName}
            </Text>
            <Pill label={statusLabel} tone={appointmentStatusTone(appointment.status)} />
          </View>
          {studentName ? (
            <Text numberOfLines={1} style={[styles.cardSub, textDir(isRTL)]}>
              {t('appointments.studentLabel')}: {studentName}
            </Text>
          ) : null}
          <Text style={[styles.cardWhen, textDir(isRTL)]}>
            {formatDateTime(appointment.preferredAt, locale)}
          </Text>
        </View>
      </View>

      <Text style={[styles.cardReason, textDir(isRTL)]}>{appointment.reason}</Text>
      {appointment.responseNote && appointment.status !== 'RESCHEDULED' ? (
        <Text style={[styles.cardNote, textDir(isRTL)]}>{appointment.responseNote}</Text>
      ) : null}
      <Text style={styles.cardRequested}>
        {t('appointments.requestedOn')} {formatDateTime(appointment.createdAt, locale)}
      </Text>

      {actions.length > 0 ? (
        <View style={styles.rescheduleBox}>
          <Text style={[styles.rescheduleTitle, textDir(isRTL)]}>
            {t('appointments.rescheduleTitle')}
          </Text>
          <Text style={[styles.rescheduleWhen, textDir(isRTL)]}>
            {formatDateTime(appointment.proposedAt, locale)}
          </Text>
          {appointment.responseNote ? (
            <Text style={[styles.rescheduleNote, textDir(isRTL)]}>
              {appointment.responseNote}
            </Text>
          ) : null}
          <View style={[rowDir(isRTL), styles.rescheduleActions]}>
            <View style={styles.rescheduleButton}>
              <PrimaryButton
                title={t('appointments.approve')}
                onPress={onApprove}
                loading={busy}
                disabled={busy}
              />
            </View>
            <View style={styles.rescheduleButton}>
              <PrimaryButton
                title={t('appointments.decline')}
                onPress={onDecline}
                variant="danger"
                disabled={busy}
              />
            </View>
          </View>
        </View>
      ) : null}
    </Card>
  );
}

// ---------------------------------------------------------- decline modal

function DeclineModal({
  appointment,
  busy,
  onClose,
  onConfirm,
}: {
  appointment: AppointmentItem | null;
  busy: boolean;
  onClose: () => void;
  onConfirm: (appointment: AppointmentItem, note: string) => void;
}) {
  const { t, isRTL } = useT();
  const [note, setNote] = useState('');

  useEffect(() => {
    if (appointment) setNote('');
  }, [appointment]);

  if (!appointment) return null;

  return (
    <Modal
      visible={appointment !== null}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.declineOverlay}>
        <Card style={styles.declineCard}>
          <Text style={[styles.declineTitle, textDir(isRTL)]}>
            {t('appointments.declineTitle')}
          </Text>
          <Text style={[styles.declineBody, textDir(isRTL)]}>
            {t('appointments.declineBody')}
          </Text>
          <Field label={t('appointments.declineNote')}>
            <Input
              value={note}
              onChangeText={setNote}
              multiline
              maxLength={APPOINTMENT_RESPONSE_NOTE_MAX}
              placeholder={t('appointments.declineNote')}
              style={styles.noteInput}
            />
            <Text style={styles.counter}>{t('common.charCount', { count: note.length, max: APPOINTMENT_RESPONSE_NOTE_MAX })}</Text>
          </Field>
          <View style={[rowDir(isRTL), styles.declineActions]}>
            <View style={styles.declineButton}>
              <PrimaryButton title={t('common.cancel')} onPress={onClose} variant="outline" />
            </View>
            <View style={styles.declineButton}>
              <PrimaryButton
                title={t('appointments.decline')}
                onPress={() => onConfirm(appointment, clampResponseNote(note))}
                variant="danger"
                loading={busy}
                disabled={busy}
              />
            </View>
          </View>
        </Card>
      </View>
    </Modal>
  );
}

// ------------------------------------------------------------- book modal

type ChildSelectionLike = {
  children: Array<{ studentId: string; fullName: string; fullNameAr: string | null }>;
};

function BookMeetingModal({
  visible,
  onClose,
  onSuccess,
  create,
  childSelection,
}: {
  visible: boolean;
  onClose: () => void;
  onSuccess: () => void;
  /** Creates the appointment on the SHARED appointments resource (parent list refreshes). */
  create: (input: AppointmentCreateInput) => Promise<void>;
  childSelection: ChildSelectionLike;
}) {
  const { t, locale, isRTL } = useT();
  // Contacts are only needed while the booking form is open.
  const contacts = useContacts({ enabled: visible });

  const [teacherId, setTeacherId] = useState<string | null>(null);
  const [studentId, setStudentId] = useState<string | null>(null);
  const [preferredAt, setPreferredAt] = useState<Date | null>(null);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<AppointmentFormErrors | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (visible) {
      setTeacherId(null);
      setStudentId(null);
      setPreferredAt(null);
      setReason('');
      setErrors(null);
      setFormError(null);
      setSubmitting(false);
    }
  }, [visible]);

  const allContacts = contacts.data ?? [];
  const teachers = useMemo(() => {
    const filtered = allContacts.filter((contact) => contact.role === 'TEACHER');
    // Defensive: parents may only ever contact teachers, so fall back to the
    // full contact list when roles are missing from an older payload.
    return filtered.length > 0 ? filtered : allContacts;
  }, [allContacts]);

  const submit = async () => {
    setFormError(null);
    const validation = validateAppointmentForm({
      teacherId: teacherId ?? '',
      preferredAt: preferredAt ? preferredAt.toISOString() : '',
      reason,
    });
    if (Object.keys(validation).length > 0) {
      setErrors(validation);
      return;
    }
    setErrors(null);
    setSubmitting(true);
    try {
      const input: AppointmentCreateInput = {
        teacherId: teacherId ?? '',
        preferredAt: (preferredAt as Date).toISOString(),
        reason: reason.trim(),
      };
      if (studentId) input.studentId = studentId;
      await create(input);
      onSuccess();
    } catch (error) {
      setFormError(apiErrorText(error, t));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.modalScreen} edges={['top', 'bottom']}>
        <View style={[rowDir(isRTL), styles.modalHeader]}>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={t('common.cancel')}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            style={({ pressed }) => [styles.closeButton, { opacity: pressed ? 0.7 : 1 }]}
          >
            <Feather name="x" size={22} color={theme.colors.primary} />
          </Pressable>
          <Text style={[styles.modalTitle, textDir(isRTL)]}>{t('appointments.formTitle')}</Text>
        </View>

        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.formContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {formError ? <ErrorBanner message={formError} onClose={() => setFormError(null)} /> : null}

          <Field
            label={t('appointments.teacherLabel')}
            error={errors?.teacherId ? t(errors.teacherId) : undefined}
          >
            <TeacherPicker
              teachers={teachers}
              loading={contacts.loading}
              selectedId={teacherId}
              isRTL={isRTL}
              locale={locale}
              onSelect={setTeacherId}
              emptyTitle={t('appointments.noTeachers')}
              emptyHint={t('messages.noContactsHint')}
              loadingKey={t('common.loading')}
            />
          </Field>

          {childSelection.children.length > 0 ? (
            <Field label={t('appointments.childLabel')}>
              <View style={[rowDir(isRTL), styles.childChips]}>
                <Pressable
                  onPress={() => setStudentId(null)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: studentId === null }}
                  style={({ pressed }) => [
                    styles.childChip,
                    studentId === null && styles.childChipSelected,
                    { opacity: pressed ? 0.8 : 1 },
                  ]}
                >
                  <Text
                    style={[
                      styles.childChipText,
                      studentId === null && styles.childChipTextSelected,
                      textDir(isRTL),
                    ]}
                  >
                    —
                  </Text>
                </Pressable>
                {childSelection.children.map((child) => {
                  const label = localizedText(child.fullName, child.fullNameAr, locale);
                  const selected = studentId === child.studentId;
                  return (
                    <Pressable
                      key={child.studentId}
                      onPress={() => setStudentId(child.studentId)}
                      accessibilityRole="button"
                      accessibilityLabel={label}
                      accessibilityState={{ selected }}
                      style={({ pressed }) => [
                        styles.childChip,
                        selected && styles.childChipSelected,
                        { opacity: pressed ? 0.8 : 1 },
                      ]}
                    >
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.childChipText,
                          selected && styles.childChipTextSelected,
                          textDir(isRTL),
                        ]}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </Field>
          ) : null}

          <DateTimeField
            label={t('appointments.dateTimeLabel')}
            placeholder={t('appointments.pickDateTime')}
            value={preferredAt}
            onChange={setPreferredAt}
            error={errors?.preferredAt ? t(errors.preferredAt) : undefined}
          />

          <Field
            label={t('appointments.reasonLabel')}
            error={errors?.reason ? t(errors.reason) : undefined}
          >
            <Input
              value={reason}
              onChangeText={setReason}
              multiline
              maxLength={APPOINTMENT_REASON_MAX}
              placeholder={t('appointments.reasonPlaceholder')}
              style={styles.reasonInput}
            />
            <Text style={styles.counter}>
              {t('common.charCount', { count: reason.length, max: APPOINTMENT_REASON_MAX })}
            </Text>
          </Field>

          <PrimaryButton
            title={submitting ? t('appointments.submitting') : t('appointments.submit')}
            onPress={() => void submit()}
            loading={submitting}
            disabled={submitting || contacts.loading}
          />
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

function TeacherPicker({
  teachers,
  loading,
  selectedId,
  onSelect,
  isRTL,
  locale,
  emptyTitle,
  emptyHint,
  loadingKey,
}: {
  teachers: Array<{ id: string; name: string; role: string | null }>;
  loading: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
  isRTL: boolean;
  locale: 'en' | 'ar';
  emptyTitle: string;
  emptyHint: string;
  loadingKey: string;
}) {
  if (loading) {
    return (
      <View style={styles.pickerBox}>
        <View style={styles.pickerInner}>
          <Skeleton height={52} width="100%" radius={theme.radius.control} />
          <Skeleton height={52} width="100%" radius={theme.radius.control} />
        </View>
      </View>
    );
  }
  if (teachers.length === 0) {
    return (
      <View style={styles.pickerBox}>
        <EmptyState icon="users" title={emptyTitle} hint={emptyHint} />
      </View>
    );
  }
  return (
    <View style={styles.pickerBox}>
      <ScrollView style={styles.pickerScroll} nestedScrollEnabled showsVerticalScrollIndicator>
        <View style={styles.pickerInner}>
          {teachers.map((teacher) => {
            const selected = teacher.id === selectedId;
            return (
              <Pressable
                key={teacher.id}
                onPress={() => onSelect(teacher.id)}
                accessibilityRole="button"
                accessibilityLabel={teacher.name}
                accessibilityState={{ selected }}
                style={({ pressed }) => [
                  rowDir(isRTL),
                  styles.teacherRow,
                  selected && styles.teacherRowSelected,
                  { opacity: pressed ? 0.85 : 1 },
                ]}
              >
                <Avatar initials={initialsOf(teacher.name)} size={34} />
                <Text numberOfLines={1} style={[styles.teacherName, textDir(isRTL)]}>
                  {localizedText(teacher.name, null, locale)}
                </Text>
                {selected ? (
                  <Feather name="check-circle" size={18} color={theme.colors.primary} />
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

// -------------------------------------------------------- date-time field

function DateTimeField({
  label,
  placeholder,
  value,
  onChange,
  error,
}: {
  label: string;
  placeholder: string;
  value: Date | null;
  onChange: (date: Date) => void;
  error?: string;
}) {
  const { t, locale, isRTL } = useT();
  const [showing, setShowing] = useState<'date' | 'time' | null>(null);
  const [draft, setDraft] = useState<Date>(() => value ?? new Date());

  const press = useCallback(() => {
    if (Platform.OS === 'android') {
      const base = value ?? new Date();
      DateTimePickerAndroid.open({
        mode: 'date',
        value: base,
        minimumDate: new Date(),
        onChange: (event: DateTimePickerEvent, date?: Date) => {
          if (event.type === 'set' && date) {
            setDraft(date);
            DateTimePickerAndroid.open({
              mode: 'time',
              value: date,
              is24Hour: true,
              onChange: (timeEvent: DateTimePickerEvent, time?: Date) => {
                if (timeEvent.type === 'set' && time) onChange(time);
              },
            });
          }
        },
      });
    } else {
      setDraft(value ?? new Date());
      setShowing('date');
    }
  }, [onChange, value]);

  return (
    <View>
      <Text style={[styles.fieldLabel, textDir(isRTL)]}>{label}</Text>
      <Pressable
        onPress={press}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value ? formatDateTime(value.toISOString(), locale) : placeholder}`}
        style={({ pressed }) => [
          rowDir(isRTL),
          styles.fieldButton,
          { opacity: pressed ? 0.85 : 1 },
          error ? styles.fieldButtonError : null,
        ]}
      >
        <Feather name="calendar" size={18} color={theme.colors.primary} />
        <Text
          numberOfLines={1}
          style={[styles.fieldButtonText, !value && styles.fieldButtonPlaceholder, textDir(isRTL)]}
        >
          {value ? formatDateTime(value.toISOString(), locale) : placeholder}
        </Text>
      </Pressable>
      {error ? <Text style={[styles.fieldError, textDir(isRTL)]}>{error}</Text> : null}
      {showing === 'date' ? (
        <RNDateTimePicker
          value={draft}
          mode="date"
          display="default"
          minimumDate={new Date()}
          onChange={(event, date) => {
            if (event.type === 'set' && date) {
              setDraft(date);
              setShowing('time');
            } else {
              setShowing(null);
            }
          }}
        />
      ) : null}
      {showing === 'time' ? (
        <RNDateTimePicker
          value={draft}
          mode="time"
          display="default"
          onChange={(event, time) => {
            setShowing(null);
            if (event.type === 'set' && time) onChange(time);
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  bannerWrap: {
    paddingHorizontal: theme.spacing.lg,
    marginBottom: theme.spacing.md,
  },
  successCard: {
    backgroundColor: theme.colors.successSoft,
    borderColor: theme.colors.successSoft,
  },
  successText: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.success,
  },
  listContent: {
    padding: theme.spacing.lg,
    gap: theme.spacing.md,
    paddingBottom: theme.spacing.xl,
  },
  cardTopRow: {
    gap: theme.spacing.md,
    alignItems: 'flex-start',
  },
  cardBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  cardTitleRow: {
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.sm,
  },
  cardTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  cardSub: {
    fontSize: 12,
    color: theme.colors.muted,
  },
  cardWhen: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.primary,
  },
  cardReason: {
    marginTop: theme.spacing.md,
    fontSize: 13,
    color: theme.colors.ink,
    lineHeight: 19,
  },
  cardNote: {
    marginTop: theme.spacing.xs,
    fontSize: 12,
    color: theme.colors.muted,
    lineHeight: 17,
  },
  cardRequested: {
    marginTop: theme.spacing.sm,
    fontSize: 11,
    color: theme.colors.muted,
  },
  rescheduleBox: {
    marginTop: theme.spacing.md,
    backgroundColor: theme.colors.accentSoft,
    borderRadius: theme.radius.control,
    padding: theme.spacing.md,
    gap: theme.spacing.xs,
  },
  rescheduleTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  rescheduleWhen: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.primary,
  },
  rescheduleNote: {
    fontSize: 12,
    color: theme.colors.muted,
    lineHeight: 17,
  },
  rescheduleActions: {
    gap: theme.spacing.md,
    marginTop: theme.spacing.sm,
  },
  rescheduleButton: {
    flex: 1,
  },
  declineOverlay: {
    flex: 1,
    backgroundColor: 'rgba(20, 35, 43, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: theme.spacing.lg,
  },
  declineCard: {
    width: '100%',
    maxWidth: 480,
    gap: theme.spacing.md,
  },
  declineTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  declineBody: {
    fontSize: 13,
    color: theme.colors.muted,
  },
  declineActions: {
    gap: theme.spacing.md,
    marginTop: theme.spacing.sm,
  },
  declineButton: {
    flex: 1,
  },
  noteInput: {
    minHeight: 88,
    paddingTop: theme.spacing.md,
    textAlignVertical: 'top',
  },
  modalScreen: {
    flex: 1,
    backgroundColor: theme.colors.mist,
  },
  modalHeader: {
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  closeButton: {
    width: theme.controlHeight,
    height: theme.controlHeight,
    borderRadius: theme.radius.control,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.paper,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.border,
  },
  modalTitle: {
    flex: 1,
    fontSize: 20,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  formContent: {
    padding: theme.spacing.lg,
    gap: theme.spacing.lg,
    paddingBottom: theme.spacing.xxl,
  },
  childChips: {
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
  },
  childChip: {
    minHeight: theme.controlHeight,
    paddingHorizontal: theme.spacing.lg,
    borderRadius: theme.radius.pill,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.paper,
    alignItems: 'center',
    justifyContent: 'center',
  },
  childChipSelected: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  childChipText: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.muted,
  },
  childChipTextSelected: {
    color: '#FFFFFF',
  },
  pickerBox: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.control,
    backgroundColor: theme.colors.paper,
    overflow: 'hidden',
  },
  pickerScroll: {
    maxHeight: 220,
  },
  pickerInner: {
    padding: theme.spacing.sm,
    gap: theme.spacing.sm,
  },
  teacherRow: {
    minHeight: theme.controlHeight,
    borderRadius: theme.radius.control,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.paper,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
    alignItems: 'center',
    gap: theme.spacing.md,
  },
  teacherRowSelected: {
    backgroundColor: theme.colors.primarySoft,
    borderColor: theme.colors.primary,
  },
  teacherName: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.ink,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.ink,
    marginBottom: theme.spacing.sm,
  },
  fieldButton: {
    minHeight: theme.controlHeight,
    borderRadius: theme.radius.control,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.paper,
    paddingHorizontal: theme.spacing.md,
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  fieldButtonError: {
    borderColor: theme.colors.danger,
  },
  fieldButtonText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: theme.colors.ink,
  },
  fieldButtonPlaceholder: {
    color: theme.colors.muted,
    fontWeight: '500',
  },
  fieldError: {
    marginTop: theme.spacing.xs,
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.danger,
  },
  reasonInput: {
    minHeight: 110,
    paddingTop: theme.spacing.md,
    textAlignVertical: 'top',
  },
  counter: {
    marginTop: theme.spacing.xs,
    fontSize: 11,
    color: theme.colors.muted,
    alignSelf: 'flex-end',
  },
});
