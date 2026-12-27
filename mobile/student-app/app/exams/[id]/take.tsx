/**
 * Exam-taking engine (stack screen, STUDENT scope). The most stateful screen
 * of the app:
 * - Entry: POST /exams/{id}/attempt; 409 ATTEMPT_ACTIVE → GET attempt
 *   (resume); 409 EXAM_NOT_OPEN → friendly error with opensAt (from the
 *   envelope error.details); 403/404 → dedicated error copy. The exam detail
 *   is fetched best-effort for the header (the attempt payload has no title).
 * - Clock: the server owns it. remainingSeconds seeds a local 1s tick; at 0 a
 *   time-over banner appears and the hand-in retries until it arrives.
 * - Autosave: answers live in {questionId: value}; PATCH is debounced ~800ms
 *   after the last change, retried with longer pauses when it fails (N1c)
 *   and flushed on question navigation, app background and screen close.
 *   Save indicator never blocks typing; EXAM_TIME_EXPIRED on a save shows the
 *   banner and offers Submit.
 * - On-phone copy (N1): filed under the SERVER attemptId, holding ONLY
 *   answers the server has not confirmed (a confirmed map sits beside the
 *   answers, like the website's exam-local-copy). Written from the newest
 *   answers on every change, pruned on save success, kept when only the
 *   session ends, wiped at sign-out and when another person signs in
 *   (auth-context). Old-version keys are removed when an attempt is adopted.
 * - Pager: one question per screen (MCQ radio list, TRUE_FALSE buttons,
 *   free-text ≤ 5000 chars with counter for the rest), prev/next (44pt) and
 *   a numbered jump grid showing answered vs unanswered.
 * - Submit: bilingual confirm (mentioning N unanswered), then POST submit
 *   with every answer; connection/timeout/5xx failures retry every few
 *   seconds until they arrive (N1c); a 404 only counts as handed in after an
 *   earlier try or a GET-attempt check (N1d); GRADED → score/grade card,
 *   SUBMITTED → awaiting-teacher card.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useT } from '@/i18n';
import { useAuth } from '@/lib/auth-context';
import {
  beginExamAttempt,
  finalizeExamAttempt,
  patchExamAttempt,
  resumeExamAttempt,
} from '@/lib/use-summary';
import { fetchExamDetail } from '@/lib/portal';
import { ApiError } from '@/lib/api-client';
import { getSessionCookieAsync } from '@/lib/session-store';
import { createExamAutosave } from '@/lib/exam-autosave';
import { deviceExamDraftStore } from '@/lib/exam-copy-store';
import {
  clearDraft,
  clearLegacyExamDrafts,
  loadDraft,
  mergeDraft,
  saveDraft,
  unsavedDraftAnswers,
} from '@/lib/exam-draft';
import { rowDir, textDir } from '@/lib/rtl';
import { formatDateTime, localizedText } from '@/lib/summary-utils';
import {
  ANSWER_MAX_CHARS,
  answerProgress,
  buildSavePayload,
  formatRemainingClock,
  isAutoRetrySubmitStatus,
  isTextAnswerQuestion,
  questionText,
  questionTypeKey,
  summarizeSubmitResult,
} from '@/lib/exam-utils';
import type { ExamAttempt, ExamDetail, ExamQuestion, ExamSubmitResult } from '@/lib/types';
import {
  BackHeader,
  Card,
  EmptyState,
  ErrorBanner,
  Input,
  Pill,
  PrimaryButton,
  Screen,
} from '@/components/ui';
import { theme } from '@/theme';

const SAVE_DEBOUNCE_MS = 800;
/** Stands for "not known" among the confirmed answers; equals no typed answer. */
const UNKNOWN_ON_SERVER = '\u0000';
/** A failed hand-in retries every few seconds until it arrives (N1c). */
const SUBMIT_RETRY_MS = 5_000;

type TakePhase = 'starting' | 'active' | 'error' | 'success';
type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

export default function ExamTakeScreen() {
  const { t, locale, isRTL } = useT();
  const { status } = useAuth();
  const params = useLocalSearchParams<{ id?: string }>();
  const id = Array.isArray(params.id) ? (params.id[0] ?? '') : (params.id ?? '');

  const [phase, setPhase] = useState<TakePhase>('starting');
  const [exam, setExam] = useState<ExamDetail | null>(null);
  const [attempt, setAttempt] = useState<ExamAttempt | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [index, setIndex] = useState(0);
  const [remaining, setRemaining] = useState(0);
  const [timeExpired, setTimeExpired] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [startError, setStartError] = useState<string | null>(null);
  const [startOpensAt, setStartOpensAt] = useState<string | null>(null);
  const [result, setResult] = useState<ExamSubmitResult | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [startNonce, setStartNonce] = useState(0);

  const tRef = useRef(t);
  tRef.current = t;
  const answersRef = useRef(answers);
  answersRef.current = answers;
  /** What the server has confirmed — the copy holds only the difference (N1a). */
  const confirmedRef = useRef<Record<string, string>>({});
  const submittedRef = useRef(false);
  const autoSubmittedRef = useRef(false);
  const submitInFlightRef = useRef(false);
  const handedInRef = useRef(false);
  /** The student left the screen: nothing may start by itself any more (P1). */
  const closedRef = useRef(false);
  /** Failed hand-in tries whose answer may have reached the server (N1d). */
  const submitAttemptsRef = useRef(0);
  /** True once a hand-in refusal (4xx, not 404-after-a-try) stopped the auto-retry. */
  const submitStoppedRef = useRef(false);
  const submitRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /**
   * The SERVER attemptId (primary key of the IN_PROGRESS row) — the on-phone
   * copy is filed under it. Without it no copy is kept (N1b).
   */
  const attemptIdRef = useRef<string | null>(null);
  const idRef = useRef(id);
  idRef.current = id;
  const phaseRef = useRef<TakePhase>(phase);
  phaseRef.current = phase;
  const timeExpiredRef = useRef(false);
  timeExpiredRef.current = timeExpired;

  const questions = attempt?.questions ?? [];
  const validIds = useMemo(() => questions.map((question) => question.id), [questions]);
  const validIdsRef = useRef(validIds);
  validIdsRef.current = validIds;
  const progress = answerProgress(answers, questions);

  const autosave = useMemo(
    () =>
      createExamAutosave({
        debounceMs: SAVE_DEBOUNCE_MS,
        getAnswers: () => answersRef.current,
        getConfirmed: () => confirmedRef.current,
        validIds: () => validIdsRef.current,
        isSubmitted: () => submittedRef.current,
        isTimeOver: () => timeExpiredRef.current,
        save: async (payload) => {
          try {
            await patchExamAttempt(idRef.current, payload);
          } catch (error) {
            // It may have arrived although its answer got lost: what the server
            // holds for these questions is unknown until a save succeeds (P1).
            const unknown = Object.fromEntries(Object.keys(payload).map((qid) => [qid, UNKNOWN_ON_SERVER]));
            confirmedRef.current = { ...confirmedRef.current, ...unknown };
            throw error;
          }
          // The server now holds these values (N1a): mark them confirmed and
          // take them out of the copy. An answer changed while the save was in
          // flight differs from the confirmed value, so it stays in the copy.
          confirmedRef.current = { ...confirmedRef.current, ...payload };
          // Screen closed meanwhile: only prune a copy that is still there. A
          // sign-out may have wiped it, and it must not come back (P1).
          if (closedRef.current && !(await loadDraft(deviceExamDraftStore, attemptIdRef.current ?? ''))) return;
          void writeCopyRef.current();
        },
        onStatus: (status) => setSaveState(status),
        onError: (error) => {
          if (error instanceof ApiError && error.code === 'EXAM_TIME_EXPIRED') {
            setTimeExpired(true);
            setRemaining(0);
          }
        },
      }),
    [],
  );

  /**
   * Write the on-phone copy from the LATEST answers, holding only answers the
   * server has not confirmed (N1a). Empty copy removes the key.
   */
  const writeCopy = useCallback(async () => {
    const attemptId = attemptIdRef.current;
    if (!attemptId || handedInRef.current) return;
    await saveDraft(
      deviceExamDraftStore,
      attemptId,
      unsavedDraftAnswers(answersRef.current, confirmedRef.current),
    );
  }, []);
  /** For the autosave controller, which is created before writeCopy exists. */
  const writeCopyRef = useRef(writeCopy);
  writeCopyRef.current = writeCopy;

  // Leaving the screen: write the copy from the latest answers and send the
  // waiting save — dispose() alone dropped it (N1a). No retry afterwards.
  useEffect(() => {
    closedRef.current = false;
    return () => {
      closedRef.current = true;
      void autosave.flush(); // one last save attempt, completes on its own
      void writeCopyRef.current();
      if (submitRetryTimerRef.current) {
        clearTimeout(submitRetryTimerRef.current);
        submitRetryTimerRef.current = null;
      }
      autosave.dispose(); // stop save retries: the screen closed (N1c)
    };
  }, [autosave]);

  const adoptAttempt = useCallback((data: ExamAttempt, draft: Record<string, string> | null = null) => {
    setAttempt(data);
    attemptIdRef.current = data.attemptId ?? null;
    confirmedRef.current = { ...(data.answers ?? {}) };
    // Answers the server never confirmed come back from the phone copy.
    const merged = mergeDraft(data.answers ?? {}, draft);
    answersRef.current = merged;
    setAnswers(merged);
    setRemaining(data.remainingSeconds);
    setIndex(0);
    submittedRef.current = false;
    autoSubmittedRef.current = false;
    handedInRef.current = false;
    submitAttemptsRef.current = 0;
    submitStoppedRef.current = false;
    setTimeExpired(false);
    setSaveState('idle');
    setPhase('active');
    // Copies of old app versions sit under `<examId>:<attemptNo>` keys with
    // no attemptId and no owner — remove them (N1b).
    void clearLegacyExamDrafts(deviceExamDraftStore);
  }, []);

  // -------------------------------------------------------- entry flow
  // Runs once per exam id (and on explicit retry); `t` is read through a ref
  // so a locale switch never re-fires the POST.
  useEffect(() => {
    let cancelled = false;
    const start = async () => {
      setPhase('starting');
      setStartError(null);
      setStartOpensAt(null);
      setResult(null);
      setSubmitError(null);
      submittedRef.current = false;
      autoSubmittedRef.current = false;
      if (!id) {
        setStartError(tRef.current('exams.notFound'));
        setPhase('error');
        return;
      }
      // Header info only (attempt payload has no title); failure is non-fatal.
      try {
        const detail = await fetchExamDetail(id);
        if (!cancelled) setExam(detail);
      } catch {
        // header info is optional — the attempt flow continues
      }
      try {
        const data = await beginExamAttempt(id);
        if (cancelled) return;
        // The copy is filed under the SERVER attemptId (N1b); without one no
        // copy is kept at all.
        const draft = await loadDraft(deviceExamDraftStore, data.attemptId ?? '');
        if (!cancelled) {
          adoptAttempt(data, draft);
          resendUnconfirmed();
        }
      } catch (error) {
        if (cancelled) return;
        if (error instanceof ApiError && error.code === 'ATTEMPT_ACTIVE') {
          try {
            const resumed = await resumeExamAttempt(id);
            if (cancelled) return;
            if (resumed.active) {
              const draft = await loadDraft(deviceExamDraftStore, resumed.attemptId ?? '');
              if (!cancelled) {
                adoptAttempt(resumed, draft);
                resendUnconfirmed();
              }
              return;
            }
            setStartError(tRef.current('examTake.error.generic'));
            setPhase('error');
          } catch {
            if (!cancelled) {
              setStartError(tRef.current('examTake.error.generic'));
              setPhase('error');
            }
          }
          return;
        }
        if (error instanceof ApiError && error.code === 'EXAM_CLOSED') {
          setStartError(tRef.current('examTake.error.examClosed'));
          setPhase('error');
          return;
        }
        if (error instanceof ApiError && error.code === 'NO_ATTEMPTS_LEFT') {
          setStartError(tRef.current('examTake.error.noAttempts'));
          setPhase('error');
          return;
        }
        if (error instanceof ApiError && error.code === 'EXAM_NOT_OPEN') {
          const details = error.details as { opensAt?: unknown } | null;
          setStartOpensAt(typeof details?.opensAt === 'string' ? details.opensAt : null);
          setStartError(tRef.current('examTake.error.notOpen'));
          setPhase('error');
          return;
        }
        if (error instanceof ApiError && error.status === 403) {
          setStartError(tRef.current('examTake.error.forbidden'));
          setPhase('error');
          return;
        }
        if (error instanceof ApiError && error.status === 404) {
          setStartError(tRef.current('exams.notFound'));
          setPhase('error');
          return;
        }
        setStartError(tRef.current('examTake.error.generic'));
        setPhase('error');
      }
    };
    void start();
    return () => {
      cancelled = true;
    };
  }, [id, startNonce, adoptAttempt]);

  // --------------------------------------------------------- autosave
  // The controller consumes the dirty flag when a save starts, so a save
  // never repeats without a new edit; a failed save restores the flag and is
  // retried by itself with longer pauses (N1c).

  /**
   * Reopening the exam must SEND what the server never confirmed (N1c, the
   * shared-phone reopen case): the copy already holds those answers, so one
   * chained save pushes them to the server.
   */
  const resendUnconfirmed = useCallback(() => {
    if (submittedRef.current) return;
    if (Object.keys(unsavedDraftAnswers(answersRef.current, confirmedRef.current)).length > 0) {
      autosave.edit();
    }
  }, [autosave]);

  // When the app comes back to the front, ask the server for the time left
  // instead of trusting a clock that stopped in the background.
  const resyncTime = useCallback(async () => {
    if (!idRef.current || submittedRef.current) return;
    try {
      const resumed = await resumeExamAttempt(idRef.current);
      if (resumed.active && !submittedRef.current) {
        setRemaining(resumed.remainingSeconds);
      }
    } catch {
      // Offline — keep the local tick; the next foreground tries again.
    }
  }, []);

  const setAnswer = useCallback(
    (questionId: string, value: string) => {
      const prev = answersRef.current;
      if (prev[questionId] === value) return;
      const next = { ...prev, [questionId]: value };
      // The ref is updated BEFORE the copy is written (N1a): the old code
      // wrote the copy from the previous render's answers, so it was always
      // one change behind and an older answer came back after a restart.
      answersRef.current = next;
      setAnswers(next);
      void writeCopyRef.current(); // copy holds only still-unconfirmed answers
      autosave.edit();
    },
    [autosave],
  );

  const goTo = useCallback(
    (next: number) => {
      void autosave.flush(); // always save on navigation (no-op when clean)
      setIndex((prev) => Math.max(0, Math.min(next, questions.length - 1)));
    },
    [autosave, questions.length],
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        void autosave.flush();
        void writeCopyRef.current();
      }
      if (nextState === 'active' && phaseRef.current === 'active' && !submittedRef.current) {
        void resyncTime();
        // Connection back: a failed save is retried at once (N1c), and a
        // hand-in that is still being retried goes out immediately too.
        void autosave.flush();
        if (
          !handedInRef.current &&
          !submitStoppedRef.current &&
          submitAttemptsRef.current > 0 &&
          !submitInFlightRef.current &&
          !submittedRef.current
        ) {
          void performSubmitRef.current();
        }
      }
    });
    return () => subscription.remove();
  }, [autosave, resyncTime]);

  // ---------------------------------------------------------- submit
  /**
   * First hand-in try answered 404: the answer may or may not have arrived.
   * Ask the server (GET attempt) whether one is still active and say what is
   * true — no active attempt any more means the hand-in DID arrive (N1d).
   */
  const firstTryReachedServer = useCallback(async (): Promise<boolean> => {
    try {
      const resumed = await resumeExamAttempt(idRef.current);
      return !resumed.active;
    } catch {
      return false; // could not ask (offline) — claim nothing, keep trying
    }
  }, []);

  const performSubmit = useCallback(async () => {
    if (submitInFlightRef.current || submittedRef.current || !idRef.current) return;
    if (submitRetryTimerRef.current) {
      clearTimeout(submitRetryTimerRef.current);
      submitRetryTimerRef.current = null;
    }
    submitStoppedRef.current = false;
    submitInFlightRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    const session = await getSessionCookieAsync();
    // Flush the last typed answer; a failed final save never blocks the
    // hand-in because the payload below carries every answer (M3).
    let payload: Record<string, string>;
    try {
      payload = await autosave.submitPayload();
    } catch {
      payload = buildSavePayload(answersRef.current, validIdsRef.current);
    }
    // The last save can take a while. If the student left and signed out
    // meanwhile, the hand-in must not go out in the next person's name (P1).
    if ((await getSessionCookieAsync()) !== session) {
      setSubmitting(false);
      submitInFlightRef.current = false;
      return;
    }
    // Only NOW is the attempt marked as handing in — everything typed so far
    // is already inside the payload.
    submittedRef.current = true;
    try {
      const summary = await finalizeExamAttempt(idRef.current, payload);
      if (attemptIdRef.current) void clearDraft(deviceExamDraftStore, attemptIdRef.current);
      handedInRef.current = true;
      submitAttemptsRef.current = 0;
      setResult(summary);
      setPhase('success');
    } catch (error) {
      const status = error instanceof ApiError ? error.status : null;
      const firstTry = submitAttemptsRef.current === 0;
      const keepTrying = () => {
        // Keep the answers; the hand-in goes out again every few seconds and
        // the screen says so (N1c). The time being over retries the same way.
        submittedRef.current = false;
        submitAttemptsRef.current += 1;
        // Not after the screen closed: whoever is signed in by then would hand
        // in these answers as their own (P1). The copy keeps what is unsaved.
        if (closedRef.current) return;
        setSubmitError(tRef.current('examTake.submitRetry'));
        submitRetryTimerRef.current = setTimeout(() => {
          submitRetryTimerRef.current = null;
          void performSubmitRef.current();
        }, SUBMIT_RETRY_MS);
      };
      // N1d: a 404 counts as handed in only after an earlier try whose answer
      // may have arrived, or once GET attempt says none is active any more.
      if (status === 404) {
        const accepted = firstTry ? await firstTryReachedServer() : true;
        if (accepted) {
          if (attemptIdRef.current) void clearDraft(deviceExamDraftStore, attemptIdRef.current);
          handedInRef.current = true;
          submitAttemptsRef.current = 0;
          setResult(null);
          setPhase('success');
        } else {
          // The attempt is still active — the hand-in did not arrive. Say so
          // and keep trying (N1d + N1c).
          keepTrying();
        }
      } else if (isAutoRetrySubmitStatus(status)) {
        // Connection lost, timeout or 5xx: try again every few seconds until
        // the hand-in arrives; the screen says so (N1c).
        keepTrying();
      } else {
        // Any other refusal: show it and stop retrying by itself (N1c).
        submittedRef.current = false;
        submitAttemptsRef.current += 1;
        submitStoppedRef.current = true;
        setSubmitError(tRef.current('examTake.submitError'));
      }
    } finally {
      setSubmitting(false);
      submitInFlightRef.current = false;
    }
  }, [autosave, firstTryReachedServer]);
  /** The retry timer and the foreground handler reach the latest performSubmit. */
  const performSubmitRef = useRef(performSubmit);
  performSubmitRef.current = performSubmit;

  const confirmSubmit = useCallback(() => {
    if (submitInFlightRef.current || submittedRef.current) return;
    const current = answerProgress(answersRef.current, questions);
    Alert.alert(
      tRef.current('examTake.confirmTitle'),
      current.unanswered > 0
        ? tRef.current('examTake.confirmBodyUnanswered', { count: current.unanswered })
        : tRef.current('examTake.confirmBody'),
      [
        { text: tRef.current('common.cancel'), style: 'cancel' },
        {
          text: tRef.current('examTake.confirmSubmit'),
          style: 'destructive',
          onPress: () => void performSubmit(),
        },
      ],
    );
  }, [performSubmit, questions]);

  // Countdown: seed from the server remainingSeconds, tick locally each second.
  useEffect(() => {
    if (phase !== 'active' || timeExpired) return;
    const interval = setInterval(() => {
      setRemaining((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(interval);
  }, [phase, timeExpired]);

  // At zero: banner + exactly one automatic submit (late submits are
  // accepted by the server; the deadline is clamped server-side).
  useEffect(() => {
    if (phase !== 'active') return;
    if (remaining <= 0 && !autoSubmittedRef.current) {
      autoSubmittedRef.current = true;
      setTimeExpired(true);
      void performSubmit();
    }
  }, [remaining, phase, performSubmit]);

  // --------------------------------------------------------- guards
  if (status === 'booting' || status === 'bootError') return null;
  if (status === 'anon') return <Redirect href="/login" />;
  if (status === 'pendingMfa') return <Redirect href="/mfa" />;
  if (status === 'notStudent') return <Redirect href="/not-student" />;

  const headerTitle = exam
    ? localizedText(exam.title, exam.titleAr, locale)
    : t('exams.title');

  if (phase === 'starting') {
    return (
      <Screen>
        <BackHeader title={headerTitle} />
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={theme.colors.primary} />
          <Text style={[styles.loadingText, textDir(isRTL)]}>{t('examTake.loading')}</Text>
        </View>
      </Screen>
    );
  }

  if (phase === 'error') {
    return (
      <Screen>
        <BackHeader title={headerTitle} />
        <View style={styles.stack}>
          <Card style={styles.errorCard}>
            <View style={styles.errorIcon}>
              <Feather name="alert-circle" size={30} color={theme.colors.danger} />
            </View>
            <Text style={[styles.errorTitle, textDir(isRTL)]}>{startError}</Text>
            {startOpensAt ? (
              <Text style={[styles.errorMeta, textDir(isRTL)]}>
                {t('exams.opensOn', { datetime: formatDateTime(startOpensAt, locale) })}
              </Text>
            ) : null}
            <PrimaryButton
              title={t('common.retry')}
              variant="outline"
              onPress={() => setStartNonce((nonce) => nonce + 1)}
            />
            <PrimaryButton
              title={t('examTake.backToExam')}
              variant="outline"
              onPress={() => router.replace(`/exams/${id}`)}
            />
          </Card>
        </View>
      </Screen>
    );
  }

  if (phase === 'success' && (result || handedInRef.current)) {
    const summary = summarizeSubmitResult(result);
    return (
      <Screen>
        <BackHeader title={headerTitle} />
        <View style={styles.stack}>
          <Card style={styles.successCard}>
            <View style={styles.successIcon}>
              <Feather
                name={summary.graded ? 'award' : 'check-circle'}
                size={38}
                color={summary.graded ? theme.colors.accent : theme.colors.success}
              />
            </View>
            <Text style={[styles.successTitle, textDir(isRTL)]}>{t(summary.headlineKey)}</Text>
            {summary.graded ? (
              <React.Fragment>
                <Text style={[styles.successLabel, textDir(isRTL)]}>{t('examTake.successScore')}</Text>
                <Text style={styles.successScore}>
                  {summary.score !== null ? summary.score : '—'}
                  {summary.scoreMax !== null ? ` / ${summary.scoreMax}` : ''}
                </Text>
                {summary.grade ? (
                  <View style={styles.successGradeRow}>
                    <Pill label={`${t('examTake.successGrade')}: ${summary.grade}`} tone="ok" />
                  </View>
                ) : null}
              </React.Fragment>
            ) : result && (result.objectiveScore !== null || result.objectiveMax !== null) ? (
              <Text style={[styles.successMeta, textDir(isRTL)]}>
                {t('examTake.objectiveScore')}: {result.objectiveScore ?? 0}/{result.objectiveMax ?? 0}
              </Text>
            ) : null}
            {summary.detailKeys.map((key) => (
              <Text key={key} style={[styles.successNote, textDir(isRTL)]}>
                {t(key)}
              </Text>
            ))}
          </Card>
          <PrimaryButton
            title={t('examTake.backToExam')}
            onPress={() => router.replace(`/exams/${id}`)}
          />
          <PrimaryButton
            title={t('examTake.backHome')}
            variant="outline"
            onPress={() => router.replace('/(tabs)')}
          />
        </View>
      </Screen>
    );
  }

  // ------------------------------------------------------ active attempt
  const question: ExamQuestion | null = questions[index] ?? null;
  const typeKey = question ? questionTypeKey(question.type) : null;

  return (
    <Screen>
      <BackHeader title={headerTitle} />
      <View style={[rowDir(isRTL), styles.statusBar]}>
        <View style={[rowDir(isRTL), styles.timerChip, timeExpired && styles.timerChipOver]}>
          <Feather
            name="clock"
            size={15}
            color={timeExpired ? theme.colors.danger : theme.colors.primary}
          />
          <View>
            <Text style={styles.timerLabel}>{t('examTake.timeRemaining')}</Text>
            <Text style={[styles.timerValue, timeExpired && styles.timerValueOver]}>
              {timeExpired ? '00:00' : formatRemainingClock(remaining)}
            </Text>
          </View>
        </View>
        <SaveIndicator state={saveState} onRetry={() => void autosave.flush()} />
      </View>

      {timeExpired ? (
        <View style={styles.bannerWrap}>
          <ErrorBanner message={`${t('examTake.timeOver')} ${t('examTake.timeOverNote')}`} />
        </View>
      ) : null}
      {submitError ? (
        <View style={styles.bannerWrap}>
          <ErrorBanner message={submitError} onClose={() => setSubmitError(null)} />
        </View>
      ) : null}

      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {question ? (
          <Card style={styles.questionCard}>
            <View style={[rowDir(isRTL), styles.questionHead]}>
              <Text style={[styles.questionCount, textDir(isRTL)]}>
                {t('examTake.questionOf', { current: index + 1, total: questions.length })}
              </Text>
              {typeKey ? <Pill label={t(typeKey)} tone="info" /> : null}
            </View>
            {question.points > 0 ? (
              <Text style={[styles.pointsText, textDir(isRTL)]}>
                {t('examTake.points', { points: question.points })}
              </Text>
            ) : null}
            <Text style={[styles.questionText, textDir(isRTL)]}>{questionText(question, locale)}</Text>
            <QuestionBody
              question={question}
              value={answers[question.id] ?? ''}
              onAnswer={(value) => setAnswer(question.id, value)}
            />
          </Card>
        ) : (
          <EmptyState icon="help-circle" title={t('examTake.error.generic')} />
        )}

        {questions.length > 0 ? (
          <Card style={styles.gridCard}>
            <View style={[rowDir(isRTL), styles.progressRow]}>
              <Text style={[styles.progressText, textDir(isRTL)]}>
                {t('examTake.answeredCount', { count: progress.answered })}
              </Text>
              {progress.unanswered > 0 ? (
                <Text style={[styles.progressTextDanger, textDir(isRTL)]}>
                  {t('examTake.unansweredCount', { count: progress.unanswered })}
                </Text>
              ) : null}
            </View>
            <View style={[rowDir(isRTL), styles.dotsWrap]}>
              {questions.map((item, dotIndex) => {
                const answered = (answers[item.id] ?? '').trim().length > 0;
                const current = dotIndex === index;
                return (
                  <Pressable
                    key={item.id}
                    onPress={() => goTo(dotIndex)}
                    accessibilityRole="button"
                    accessibilityLabel={t('examTake.questionLabel', { count: dotIndex + 1 })}
                    accessibilityState={{ selected: current }}
                    hitSlop={4}
                    style={({ pressed }) => [
                      styles.dot,
                      current && styles.dotCurrent,
                      !current && answered && styles.dotAnswered,
                      { opacity: pressed && !current ? 0.7 : 1 },
                    ]}
                  >
                    <Text
                      style={[
                        styles.dotText,
                        current && styles.dotTextCurrent,
                        !current && answered && styles.dotTextAnswered,
                      ]}
                    >
                      {dotIndex + 1}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </Card>
        ) : null}
      </ScrollView>

      <View style={styles.bottomBar}>
        <View style={[rowDir(isRTL), styles.navRow]}>
          <View style={styles.navButton}>
            <PrimaryButton
              title={t('examTake.previous')}
              onPress={() => goTo(index - 1)}
              variant="outline"
              disabled={index === 0}
            />
          </View>
          <View style={styles.navButton}>
            <PrimaryButton
              title={t('examTake.next')}
              onPress={() => goTo(index + 1)}
              variant="outline"
              disabled={index >= questions.length - 1}
            />
          </View>
        </View>
        <PrimaryButton
          title={submitting ? t('examTake.submitting') : t('examTake.submit')}
          onPress={confirmSubmit}
          loading={submitting}
          disabled={submitting}
        />
      </View>
    </Screen>
  );
}

// ------------------------------------------------------------- question body

function QuestionBody({
  question,
  value,
  onAnswer,
}: {
  question: ExamQuestion;
  value: string;
  onAnswer: (value: string) => void;
}) {
  const { t, isRTL } = useT();
  if (isTextAnswerQuestion(question)) {
    return (
      <View style={styles.answerStack}>
        <Input
          value={value}
          onChangeText={(text) => onAnswer(text.slice(0, ANSWER_MAX_CHARS))}
          placeholder={t('examTake.answerPlaceholder')}
          multiline
          textAlignVertical="top"
          maxLength={ANSWER_MAX_CHARS}
          style={styles.answerInput}
        />
        <Text style={styles.counter}>
          {t('common.charCount', { count: value.length, max: ANSWER_MAX_CHARS })}
        </Text>
      </View>
    );
  }

  const options = question.options ?? [];

  // TRUE_FALSE renders as two compact buttons; MCQ as a radio-style list.
  if (String(question.type ?? '').trim().toUpperCase() === 'TRUE_FALSE') {
    return (
      <View style={[rowDir(isRTL), styles.tfRow]}>
        {options.map((option) => {
          const selected = value === option;
          return (
            <Pressable
              key={option}
              onPress={() => onAnswer(option)}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              style={({ pressed }) => [
                styles.tfButton,
                selected && styles.tfButtonSelected,
                { opacity: pressed ? 0.85 : 1 },
              ]}
            >
              <Text style={[styles.tfText, textDir(isRTL), selected && styles.tfTextSelected]}>
                {option}
              </Text>
            </Pressable>
          );
        })}
      </View>
    );
  }

  return (
    <View style={styles.optionStack}>
      {options.map((option) => {
        const selected = value === option;
        return (
          <Pressable
            key={option}
            onPress={() => onAnswer(option)}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            style={({ pressed }) => [
              rowDir(isRTL),
              styles.optionRow,
              selected && styles.optionRowSelected,
              { opacity: pressed ? 0.85 : 1 },
            ]}
          >
            <View style={[styles.radioOuter, selected && styles.radioOuterSelected]}>
              {selected ? <View style={styles.radioInner} /> : null}
            </View>
            <Text style={[styles.optionText, textDir(isRTL)]}>{option}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// ----------------------------------------------------------- save indicator

function SaveIndicator({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
  const { t, isRTL } = useT();
  if (state === 'error') {
    return (
      <Pressable
        onPress={onRetry}
        accessibilityRole="button"
        accessibilityLabel={t('examTake.saveFailed')}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        style={[rowDir(isRTL), styles.saveRow]}
      >
        <Feather name="alert-triangle" size={13} color={theme.colors.danger} />
        <Text style={styles.saveError}>{t('examTake.saveFailed')}</Text>
      </Pressable>
    );
  }
  if (state === 'dirty' || state === 'saving') {
    return (
      <View style={[rowDir(isRTL), styles.saveRow]}>
        <ActivityIndicator size="small" color={theme.colors.muted} />
        <Text style={styles.saveMuted}>{t('examTake.saving')}</Text>
      </View>
    );
  }
  return (
    <View style={[rowDir(isRTL), styles.saveRow]}>
      <Feather name="check" size={13} color={theme.colors.success} />
      <Text style={styles.saveOk}>{t('examTake.saved')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.md,
    padding: theme.spacing.xl,
  },
  loadingText: {
    fontSize: 14,
    fontWeight: '600',
    color: theme.colors.muted,
  },
  stack: {
    paddingHorizontal: theme.spacing.lg,
    gap: theme.spacing.lg,
    paddingBottom: theme.spacing.xl,
  },
  statusBar: {
    paddingHorizontal: theme.spacing.lg,
    paddingBottom: theme.spacing.sm,
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.sm,
  },
  timerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    backgroundColor: theme.colors.paper,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.control,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    minHeight: theme.controlHeight,
    ...theme.shadow,
  },
  timerChipOver: {
    backgroundColor: theme.colors.dangerSoft,
    borderColor: theme.colors.dangerSoft,
  },
  timerLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: theme.colors.muted,
  },
  timerValue: {
    fontSize: 16,
    fontWeight: '800',
    color: theme.colors.ink,
    fontVariant: ['tabular-nums'],
  },
  timerValueOver: {
    color: theme.colors.danger,
  },
  saveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
    minHeight: theme.controlHeight,
  },
  saveMuted: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.muted,
  },
  saveOk: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.success,
  },
  saveError: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.danger,
  },
  bannerWrap: {
    paddingHorizontal: theme.spacing.lg,
    paddingBottom: theme.spacing.sm,
  },
  content: {
    paddingHorizontal: theme.spacing.lg,
    gap: theme.spacing.lg,
    paddingBottom: theme.spacing.lg,
  },
  questionCard: {
    gap: theme.spacing.sm,
  },
  questionHead: {
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.sm,
  },
  questionCount: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.muted,
  },
  pointsText: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.accent,
  },
  questionText: {
    fontSize: 16,
    fontWeight: '700',
    color: theme.colors.ink,
    lineHeight: 23,
  },
  optionStack: {
    gap: theme.spacing.sm,
    marginTop: theme.spacing.xs,
  },
  optionRow: {
    alignItems: 'center',
    gap: theme.spacing.md,
    minHeight: theme.controlHeight,
    borderRadius: theme.radius.control,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.paper,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
  },
  optionRowSelected: {
    borderColor: theme.colors.primary,
    backgroundColor: theme.colors.primarySoft,
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.paper,
  },
  radioOuterSelected: {
    borderColor: theme.colors.primary,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: theme.colors.primary,
  },
  optionText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: theme.colors.ink,
    lineHeight: 20,
  },
  tfRow: {
    gap: theme.spacing.md,
    marginTop: theme.spacing.xs,
  },
  tfButton: {
    flex: 1,
    minHeight: theme.controlHeight,
    borderRadius: theme.radius.control,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.paper,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
  },
  tfButtonSelected: {
    borderColor: theme.colors.primary,
    backgroundColor: theme.colors.primarySoft,
  },
  tfText: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.ink,
  },
  tfTextSelected: {
    color: theme.colors.primary,
  },
  answerStack: {
    gap: theme.spacing.xs,
    marginTop: theme.spacing.xs,
  },
  answerInput: {
    minHeight: 140,
    paddingTop: theme.spacing.md,
    paddingBottom: theme.spacing.md,
  },
  counter: {
    alignSelf: 'flex-end',
    fontSize: 11,
    color: theme.colors.muted,
  },
  gridCard: {
    gap: theme.spacing.sm,
  },
  progressRow: {
    alignItems: 'center',
    gap: theme.spacing.md,
  },
  progressText: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.muted,
  },
  progressTextDanger: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.danger,
  },
  dotsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
  },
  dot: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.colors.mist,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotAnswered: {
    backgroundColor: theme.colors.successSoft,
  },
  dotCurrent: {
    backgroundColor: theme.colors.primary,
  },
  dotText: {
    fontSize: 13,
    fontWeight: '800',
    color: theme.colors.muted,
  },
  dotTextAnswered: {
    color: theme.colors.success,
  },
  dotTextCurrent: {
    color: '#FFFFFF',
  },
  bottomBar: {
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.sm,
    paddingBottom: theme.spacing.lg,
    gap: theme.spacing.md,
    backgroundColor: theme.colors.mist,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.colors.border,
  },
  navRow: {
    gap: theme.spacing.md,
  },
  navButton: {
    flex: 1,
  },
  errorCard: {
    gap: theme.spacing.md,
    alignItems: 'center',
  },
  errorIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: theme.colors.dangerSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.ink,
    textAlign: 'center',
  },
  errorMeta: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.muted,
    textAlign: 'center',
  },
  successCard: {
    gap: theme.spacing.md,
    alignItems: 'center',
  },
  successIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: theme.colors.mist,
    alignItems: 'center',
    justifyContent: 'center',
  },
  successTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: theme.colors.ink,
    textAlign: 'center',
  },
  successLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.muted,
  },
  successScore: {
    fontSize: 34,
    fontWeight: '800',
    color: theme.colors.primary,
  },
  successGradeRow: {
    marginTop: theme.spacing.xs,
  },
  successMeta: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.ink,
  },
  successNote: {
    fontSize: 13,
    color: theme.colors.muted,
    textAlign: 'center',
    lineHeight: 19,
  },
});
