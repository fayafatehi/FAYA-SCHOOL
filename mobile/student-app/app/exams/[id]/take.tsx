/**
 * Exam-taking engine (stack screen, STUDENT scope). The most stateful screen
 * of the app:
 * - Entry: POST /exams/{id}/attempt; 409 ATTEMPT_ACTIVE → GET attempt
 *   (resume); 409 EXAM_NOT_OPEN → friendly error with opensAt (from the
 *   envelope error.details); 403/404 → dedicated error copy. The exam detail
 *   is fetched best-effort for the header (the attempt payload has no title).
 * - Clock: the server owns it. remainingSeconds seeds a local 1s tick; at 0 a
 *   time-over banner appears and the submit fires exactly once.
 * - Autosave: answers live in {questionId: value}; PATCH is debounced ~800ms
 *   after the last change and also flushed on question navigation and on app
 *   background. Save indicator never blocks typing; EXAM_TIME_EXPIRED on a
 *   save shows the banner and offers Submit.
 * - Pager: one question per screen (MCQ radio list, TRUE_FALSE buttons,
 *   free-text ≤ 5000 chars with counter for the rest), prev/next (44pt) and
 *   a numbered jump grid showing answered vs unanswered.
 * - Submit: bilingual confirm (mentioning N unanswered), then POST submit;
 *   GRADED → score/grade card, SUBMITTED → awaiting-teacher card.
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
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiError } from '@/lib/api-client';
import { createExamAutosave } from '@/lib/exam-autosave';
import { clearDraft, loadDraft, mergeDraft, saveDraft, type DraftStore } from '@/lib/exam-draft';
import { rowDir, textDir } from '@/lib/rtl';
import { formatDateTime, localizedText } from '@/lib/summary-utils';
import {
  ANSWER_MAX_CHARS,
  answerProgress,
  buildSavePayload,
  formatRemainingClock,
  isTextAnswerQuestion,
  questionText,
  questionTypeKey,
  resolveSubmitOutcome,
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

/** AsyncStorage-backed draft store (M3: unconfirmed answers survive a restart). */
const draftStore: DraftStore = {
  get: (key) => AsyncStorage.getItem(key),
  set: (key, value) => AsyncStorage.setItem(key, value),
  remove: (key) => AsyncStorage.removeItem(key),
};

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
  const submittedRef = useRef(false);
  const autoSubmittedRef = useRef(false);
  const submitInFlightRef = useRef(false);
  const handedInRef = useRef(false);
  /** Draft identity "<examId>:<attemptNo>" (one active attempt per exam). */
  const attemptIdRef = useRef<string | null>(null);
  const idRef = useRef(id);
  idRef.current = id;
  const phaseRef = useRef<TakePhase>(phase);
  phaseRef.current = phase;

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
        validIds: () => validIdsRef.current,
        isSubmitted: () => submittedRef.current,
        save: async (payload) => {
          await patchExamAttempt(idRef.current, payload);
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
  useEffect(() => () => autosave.dispose(), [autosave]);

  // Delete the local draft when the session ends (sign-out / 401 self-heal).
  useEffect(() => {
    if (status !== 'authed' && attemptIdRef.current) {
      void clearDraft(draftStore, attemptIdRef.current);
    }
  }, [status]);

  const adoptAttempt = useCallback(
    (data: ExamAttempt, draft: Record<string, string> | null = null) => {
      setAttempt(data);
      attemptIdRef.current = `${idRef.current}:${data.attemptNo}`;
      // Answers the server never confirmed come back from the phone draft.
      setAnswers(mergeDraft(data.answers ?? {}, draft));
      setRemaining(data.remainingSeconds);
      setIndex(0);
      submittedRef.current = false;
      autoSubmittedRef.current = false;
      handedInRef.current = false;
      setTimeExpired(false);
      setSaveState('idle');
      setPhase('active');
    },
    [],
  );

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
        const draft = await loadDraft(draftStore, `${id}:${data.attemptNo}`);
        if (!cancelled) adoptAttempt(data, draft);
      } catch (error) {
        if (cancelled) return;
        if (error instanceof ApiError && error.code === 'ATTEMPT_ACTIVE') {
          try {
            const resumed = await resumeExamAttempt(id);
            if (cancelled) return;
            if (resumed.active) {
              const draft = await loadDraft(draftStore, `${id}:${resumed.attemptNo}`);
              if (!cancelled) adoptAttempt(resumed, draft);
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
  // never repeats without a new edit; a failed save restores the flag (M3).

  const persistDraft = useCallback(async () => {
    const attemptId = attemptIdRef.current;
    if (!attemptId || submittedRef.current) return;
    await saveDraft(draftStore, attemptId, answersRef.current);
  }, []);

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
      setAnswers((prev) => (prev[questionId] === value ? prev : { ...prev, [questionId]: value }));
      autosave.edit();
      void persistDraft();
    },
    [autosave, persistDraft],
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
        void persistDraft();
      }
      if (nextState === 'active' && phaseRef.current === 'active' && !submittedRef.current) {
        void resyncTime();
      }
    });
    return () => subscription.remove();
  }, [autosave, persistDraft, resyncTime]);

  // ---------------------------------------------------------- submit
  const performSubmit = useCallback(async () => {
    if (submitInFlightRef.current || submittedRef.current || !idRef.current) return;
    submitInFlightRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    // Flush the last typed answer; a failed final save never blocks the
    // hand-in because the payload below carries every answer (M3).
    let payload: Record<string, string>;
    try {
      payload = await autosave.submitPayload();
    } catch {
      payload = buildSavePayload(answersRef.current, validIdsRef.current);
    }
    // Only NOW is the attempt marked as handing in — everything typed so far
    // is already inside the payload.
    submittedRef.current = true;
    try {
      const summary = await finalizeExamAttempt(idRef.current, payload);
      if (attemptIdRef.current) void clearDraft(draftStore, attemptIdRef.current);
      handedInRef.current = true;
      setResult(summary);
      setPhase('success');
    } catch (error) {
      const outcome = resolveSubmitOutcome(error instanceof ApiError ? error.status : null);
      if (outcome.handedIn) {
        // A repeat hand-in answering 404: the first try DID arrive.
        if (attemptIdRef.current) void clearDraft(draftStore, attemptIdRef.current);
        handedInRef.current = true;
        setResult(null);
        setPhase('success');
      } else {
        // Keep the answers and let the student try again until it arrives.
        submittedRef.current = false;
        setSubmitError(tRef.current('examTake.submitError'));
      }
    } finally {
      setSubmitting(false);
      submitInFlightRef.current = false;
    }
  }, [autosave]);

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
