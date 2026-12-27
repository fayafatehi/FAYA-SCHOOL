/**
 * Homework detail (stack screen, STUDENT scope): assignment header (title,
 * subject, due date, max score, class, teacher), instructions, the student's
 * own submission panel (status, submitted-at, late flag, score/feedback,
 * attached file) and the multipart submit form — written answer (≤ 5000 chars,
 * mirrored from the backend MAX_CONTENT) and/or an optional file via
 * expo-document-picker (allowed extensions, ≤ 10 MB).
 * - The backend has no GET /assignments/{id}; the row is resolved from the
 *   STUDENT-scoped list (see useHomeworkDetail) and re-fetched after submit.
 * - CLOSED assignments hide the form behind an explanatory banner.
 * - Validation errors render inline (localized); a successful submit shows a
 *   success banner and refreshes the detail (re-submit = "Update submission").
 */
import React, { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { useT } from '@/i18n';
import { useAuth } from '@/lib/auth-context';
import { submitHomework, useHomeworkDetail } from '@/lib/use-summary';
import { ApiError } from '@/lib/api-client';
import { apiErrorText, submissionErrorText } from '@/lib/errors';
import { rowDir, textDir } from '@/lib/rtl';
import { formatDate, formatDateTime, localizedText } from '@/lib/summary-utils';
import {
  PICKER_MIME_TYPES,
  SUBMISSION_CONTENT_MAX,
  formatFileSize,
  storedFileName,
  submissionFormValid,
  validateSubmissionDraft,
  type SubmissionFormErrors,
} from '@/lib/homework-submit';
import {
  SUBMISSION_LABEL_KEYS,
  SUBMISSION_TONES,
  hasExistingSubmission,
  isClosedAssignment,
  isLateSubmissionView,
  submissionViewStatus,
} from '@/lib/homework-utils';
import type { SubmissionDraft,
  HomeworkItem,
  PickedFile } from '@/lib/types';
import {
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
  SectionTitle,
  Skeleton,
  SuccessBanner,
  type PillTone,
} from '@/components/ui';
import { theme } from '@/theme';

export default function HomeworkDetailScreen() {
  const { t, locale, isRTL } = useT();
  const { status } = useAuth();
  const params = useLocalSearchParams<{ id?: string }>();
  const id = Array.isArray(params.id) ? (params.id[0] ?? '') : (params.id ?? '');
  const detail = useHomeworkDetail(id);

  if (status === 'booting' || status === 'bootError') return null;
  if (status === 'anon') return <Redirect href="/login" />;
  if (status === 'pendingMfa') return <Redirect href="/mfa" />;
  if (status === 'notStudent') return <Redirect href="/not-student" />;

  const item = detail.item;

  const renderBody = () => {
    if (detail.loading && !item) {
      return <DetailSkeleton />;
    }
    if (detail.error && !item) {
      return <ErrorState message={apiErrorText(detail.error, t)} onRetry={() => void detail.refresh()} />;
    }
    if (detail.notFound || !item) {
      return <EmptyState icon="clipboard" title={t('homework.notFound')} />;
    }

    const closed = isClosedAssignment(item);
    const subject = localizedText(item.subject?.name, item.subject?.nameAr, locale);
    const className = localizedText(item.classRoom?.name, item.classRoom?.nameAr, locale);

    return (
      <View style={styles.stack}>
        <Card style={styles.headerCard}>
          <Text style={[styles.title, textDir(isRTL)]}>
            {localizedText(item.title, item.titleAr, locale)}
          </Text>
          {subject ? (
            <View style={styles.subjectRow}>
              <Pill label={subject} tone="info" />
            </View>
          ) : null}
          <View style={styles.metaStack}>
            <MetaRow
              isRTL={isRTL}
              icon="calendar"
              label={`${t('overview.dueOn')} ${item.dueDate ? formatDate(item.dueDate, locale) : '—'}`}
            />
            <MetaRow isRTL={isRTL} icon="award" label={`${t('overview.maxScore')} ${item.maxScore}`} />
            {className ? (
              <MetaRow isRTL={isRTL} icon="users" label={`${t('settings.class')}: ${className}`} />
            ) : null}
            {item.teacherName ? (
              <MetaRow isRTL={isRTL} icon="user" label={`${t('homework.detail.teacher')}: ${item.teacherName}`} />
            ) : null}
          </View>
        </Card>

        {item.description ? (
          <Card>
            <SectionTitle>{t('homework.detail.description')}</SectionTitle>
            <Text style={[styles.bodyText, textDir(isRTL)]}>{item.description}</Text>
          </Card>
        ) : null}

        <SubmissionPanel item={item} />

        {closed ? (
          <View style={[rowDir(isRTL), styles.closedBanner]}>
            <Feather name="lock" size={18} color={theme.colors.muted} />
            <Text style={[styles.closedText, textDir(isRTL), styles.flexOne]}>
              {t('homework.closedNote')}
            </Text>
          </View>
        ) : (
          <SubmissionForm item={item} onSubmitted={() => void detail.refresh()} />
        )}
      </View>
    );
  };

  return (
    <Screen>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={detail.refreshing}
            onRefresh={() => void detail.refresh()}
            tintColor={theme.colors.primary}
            colors={[theme.colors.primary, theme.colors.accent]}
          />
        }
      >
        {detail.stale ? <StaleNotice /> : null}
        <BackHeader title={t('homework.title')} />
        {renderBody()}
      </ScrollView>
    </Screen>
  );
}

// --------------------------------------------------------------- meta row

function MetaRow({
  icon,
  label,
  isRTL,
}: {
  icon: 'calendar' | 'award' | 'users' | 'user';
  label: string;
  isRTL: boolean;
}) {
  return (
    <View style={[rowDir(isRTL), styles.metaRow]}>
      <Feather name={icon} size={13} color={theme.colors.muted} />
      <Text style={[styles.metaText, textDir(isRTL)]}>{label}</Text>
    </View>
  );
}

// -------------------------------------------------------- submission panel

function SubmissionPanel({ item }: { item: HomeworkItem }) {
  const { t, locale, isRTL } = useT();
  const submission = item.mySubmission;
  const status = submissionViewStatus(submission);
  const late = isLateSubmissionView(submission);
  const badgeKey = SUBMISSION_LABEL_KEYS[status];
  const badgeTone = SUBMISSION_TONES[status] as PillTone;

  return (
    <Card>
      <SectionTitle>{t('homework.detail.mySubmission')}</SectionTitle>
      {!submission ? (
        <Text style={[styles.mutedText, textDir(isRTL)]}>{t('homework.detail.noSubmission')}</Text>
      ) : (
        <View style={styles.subStack}>
          <View style={[rowDir(isRTL), styles.badgeRow]}>
            <Pill label={t(badgeKey)} tone={badgeTone} />
            {late ? (
              <View style={[rowDir(isRTL), styles.lateChip]}>
                <View style={styles.lateDot} />
                <Text style={[styles.lateText, textDir(isRTL)]}>{t('homework.lateBadge')}</Text>
              </View>
            ) : null}
            {submission.score !== null && submission.score !== undefined ? (
              <Text style={[styles.scoreText, textDir(isRTL)]}>
                {t('overview.score')}: {submission.score}
              </Text>
            ) : null}
          </View>
          {submission.submittedAt ? (
            <Text style={[styles.subLine, textDir(isRTL)]}>
              {t('homework.detail.submittedOn')} {formatDateTime(submission.submittedAt, locale)}
            </Text>
          ) : null}
          {submission.feedback ? (
            <View style={styles.feedbackBox}>
              <Text style={[styles.feedbackLabel, textDir(isRTL)]}>{t('homework.detail.feedback')}</Text>
              <Text style={[styles.bodyText, textDir(isRTL)]}>{submission.feedback}</Text>
            </View>
          ) : null}
          {storedFileName(submission.fileUrl) ? (
            <View style={[rowDir(isRTL), styles.fileRow]}>
              <Feather name="file-text" size={14} color={theme.colors.muted} />
              <Text numberOfLines={1} style={[styles.fileText, textDir(isRTL)]}>
                {t('homework.detail.attachedFile')}: {storedFileName(submission.fileUrl)}
              </Text>
            </View>
          ) : null}
        </View>
      )}
    </Card>
  );
}

// ----------------------------------------------------------- submit form

function SubmissionForm({ item, onSubmitted }: { item: HomeworkItem; onSubmitted: () => void }) {
  const { t, isRTL } = useT();
  const existing = hasExistingSubmission(item);
  // Prefill a re-submission from the server row (the backend ships content for
  // exactly this); state is initialized once so a post-submit refetch never
  // clobbers in-progress edits.
  const [content, setContent] = useState<string>(() => item.mySubmission?.content ?? '');
  const currentFileName = storedFileName(item.mySubmission?.fileUrl);
  const [file, setFile] = useState<PickedFile | null>(null);
  /** M5: the student asked to remove the previously handed-in file. */
  const [removeCurrentFile, setRemoveCurrentFile] = useState(false);
  const [errors, setErrors] = useState<SubmissionFormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const resetFeedback = useCallback(() => {
    setServerError(null);
    setSuccess(null);
  }, []);

  const pickFile = useCallback(async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        multiple: false,
        type: [...PICKER_MIME_TYPES],
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset) return;
      setFile({
        uri: asset.uri,
        name: asset.name || 'attachment',
        size: asset.size ?? 0,
        mimeType: asset.mimeType ?? null,
      });
      setRemoveCurrentFile(false);
      setErrors((prev) => ({ ...prev, file: undefined, form: undefined }));
      resetFeedback();
    } catch {
      setServerError(t('common.error.generic'));
    }
  }, [resetFeedback, t]);

  const removeFile = useCallback(() => {
    setFile(null);
    setErrors((prev) => ({ ...prev, file: undefined, form: undefined }));
    resetFeedback();
  }, [resetFeedback]);

  const submit = useCallback(async () => {
    const draft: SubmissionDraft = {
      content,
      file,
      removeFile: removeCurrentFile && Boolean(currentFileName),
    };
    const keptFile = Boolean(currentFileName) && !draft.removeFile;
    const validation = validateSubmissionDraft(draft, { keptFile });
    setErrors(validation);
    resetFeedback();
    if (!submissionFormValid(validation)) return;

    setSubmitting(true);
    try {
      await submitHomework(item.id, draft);
      setSuccess(t(existing ? 'homework.form.successUpdate' : 'homework.form.success'));
      setFile(null);
      setRemoveCurrentFile(false);
      onSubmitted();
    } catch (error) {
      setServerError(
        error instanceof ApiError ? submissionErrorText(error, t) : t('common.error.unknown'),
      );
    } finally {
      setSubmitting(false);
    }
  }, [content, currentFileName, existing, file, item.id, onSubmitted, removeCurrentFile, resetFeedback, t]);

  const sizeLabel = file ? formatFileSize(file.size) : '';
  const counter = t('common.charCount', {
    count: Math.min(content.length, SUBMISSION_CONTENT_MAX),
    max: SUBMISSION_CONTENT_MAX,
  });

  return (
    <Card>
      <SectionTitle>{t('homework.form.title')}</SectionTitle>

      {success ? (
        <View style={styles.bannerGap}>
          <SuccessBanner message={success} onClose={() => setSuccess(null)} />
        </View>
      ) : null}
      {serverError ? (
        <View style={styles.bannerGap}>
          <ErrorBanner message={serverError} onClose={() => setServerError(null)} />
        </View>
      ) : null}
      {errors.form ? (
        <View style={styles.bannerGap}>
          <ErrorBanner message={t(errors.form)} />
        </View>
      ) : null}

      <View style={styles.formStack}>
        <Field
          label={t('homework.form.contentLabel')}
          error={errors.content ? t(errors.content, { max: SUBMISSION_CONTENT_MAX }) : undefined}
        >
          <Input
            value={content}
            onChangeText={(text) => {
              setContent(text);
              setErrors((prev) => ({ ...prev, content: undefined, form: undefined }));
              resetFeedback();
            }}
            placeholder={t('homework.form.contentPlaceholder')}
            multiline
            textAlignVertical="top"
            style={styles.textArea}
          />
          <Text style={styles.counter}>{counter}</Text>
        </Field>

        <View style={styles.attachStack}>
          <PrimaryButton
            title={file ? t('homework.form.replaceFile') : t('homework.form.attach')}
            onPress={() => void pickFile()}
            variant="outline"
          />
          {file ? (
            <View style={styles.pickedFileCard}>
              <View style={[rowDir(isRTL), styles.pickedFileRow]}>
                <Feather name="file-text" size={16} color={theme.colors.primary} />
                <View style={styles.pickedFileBody}>
                  <Text numberOfLines={1} style={styles.pickedFileName}>
                    {file.name}
                  </Text>
                  {sizeLabel ? <Text style={styles.pickedFileSize}>{sizeLabel}</Text> : null}
                </View>
                <PrimaryButton
                  title={t('homework.form.removeFile')}
                  onPress={removeFile}
                  variant="outline"
                  accessibilityLabel={t('homework.form.removeFile')}
                />
              </View>
              {errors.file ? <Text style={styles.fileError}>{t(errors.file)}</Text> : null}
            </View>
          ) : errors.file ? (
            <Text style={styles.fileError}>{t(errors.file)}</Text>
          ) : null}
          {file === null && currentFileName && !removeCurrentFile ? (
            <View style={styles.pickedFileCard}>
              <View style={[rowDir(isRTL), styles.pickedFileRow]}>
                <Feather name="file-text" size={16} color={theme.colors.muted} />
                <View style={styles.pickedFileBody}>
                  <Text numberOfLines={1} style={styles.pickedFileName}>
                    {t('homework.form.currentFile')}: {currentFileName}
                  </Text>
                </View>
                <PrimaryButton
                  title={t('homework.form.removeFile')}
                  onPress={() => setRemoveCurrentFile(true)}
                  variant="outline"
                  accessibilityLabel={t('homework.form.removeFile')}
                />
              </View>
            </View>
          ) : null}
          {file === null && currentFileName && removeCurrentFile ? (
            <View style={styles.pickedFileCard}>
              <View style={[rowDir(isRTL), styles.pickedFileRow]}>
                <Feather name="alert-triangle" size={16} color={theme.colors.accent} />
                <View style={styles.pickedFileBody}>
                  <Text numberOfLines={2} style={styles.pickedFileName}>
                    {t('homework.form.fileWillBeRemoved')}
                  </Text>
                </View>
                <PrimaryButton
                  title={t('homework.form.keepFile')}
                  onPress={() => setRemoveCurrentFile(false)}
                  variant="outline"
                  accessibilityLabel={t('homework.form.keepFile')}
                />
              </View>
            </View>
          ) : null}
        </View>

        <PrimaryButton
          title={
            submitting
              ? t('homework.form.submitting')
              : existing
                ? t('homework.form.submitUpdate')
                : t('homework.form.submit')
          }
          onPress={() => void submit()}
          loading={submitting}
        />
      </View>
    </Card>
  );
}

function DetailSkeleton() {
  return (
    <View style={styles.stack}>
      <Card>
        <Skeleton height={22} width="70%" />
        <Skeleton height={20} width={90} radius={theme.radius.pill} />
        <Skeleton height={14} width="55%" />
        <Skeleton height={14} width="45%" />
      </Card>
      <Card>
        <Skeleton height={16} width="40%" />
        <Skeleton height={14} width="90%" />
        <Skeleton height={14} width="75%" />
      </Card>
      <Card>
        <Skeleton height={16} width="50%" />
        <Skeleton height={120} width="100%" radius={theme.radius.control} />
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  content: {
    paddingBottom: theme.spacing.xl,
  },
  stack: {
    paddingHorizontal: theme.spacing.lg,
    gap: theme.spacing.lg,
    paddingBottom: theme.spacing.xl,
  },
  headerCard: {
    gap: theme.spacing.sm,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    color: theme.colors.ink,
    lineHeight: 27,
  },
  subjectRow: {
    marginTop: theme.spacing.xs,
  },
  metaStack: {
    gap: theme.spacing.xs,
    marginTop: theme.spacing.xs,
  },
  metaRow: {
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  metaText: {
    fontSize: 13,
    color: theme.colors.muted,
    fontWeight: '600',
  },
  bodyText: {
    fontSize: 14,
    color: theme.colors.ink,
    lineHeight: 21,
  },
  mutedText: {
    fontSize: 13,
    color: theme.colors.muted,
  },
  subStack: {
    gap: theme.spacing.sm,
    marginTop: theme.spacing.xs,
  },
  badgeRow: {
    gap: theme.spacing.sm,
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  lateChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  lateDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.colors.danger,
  },
  lateText: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.danger,
  },
  scoreText: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.success,
  },
  subLine: {
    fontSize: 12,
    color: theme.colors.muted,
  },
  feedbackBox: {
    backgroundColor: theme.colors.mist,
    borderRadius: theme.radius.control,
    padding: theme.spacing.md,
    gap: theme.spacing.xs,
  },
  feedbackLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.muted,
  },
  fileRow: {
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  fileText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.ink,
  },
  closedBanner: {
    backgroundColor: theme.colors.accentSoft,
    borderRadius: theme.radius.control,
    padding: theme.spacing.md,
    gap: theme.spacing.sm,
    alignItems: 'center',
  },
  closedText: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.ink,
  },
  flexOne: {
    flex: 1,
  },
  bannerGap: {
    marginBottom: theme.spacing.md,
  },
  formStack: {
    gap: theme.spacing.lg,
    marginTop: theme.spacing.xs,
  },
  textArea: {
    minHeight: 120,
    paddingTop: theme.spacing.md,
    paddingBottom: theme.spacing.md,
  },
  counter: {
    alignSelf: 'flex-end',
    marginTop: theme.spacing.xs,
    fontSize: 11,
    color: theme.colors.muted,
  },
  attachStack: {
    gap: theme.spacing.sm,
  },
  pickedFileCard: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.control,
    backgroundColor: theme.colors.paper,
    padding: theme.spacing.md,
  },
  pickedFileRow: {
    alignItems: 'center',
    gap: theme.spacing.md,
  },
  pickedFileBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  pickedFileName: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.ink,
  },
  pickedFileSize: {
    fontSize: 11,
    color: theme.colors.muted,
  },
  fileError: {
    marginTop: theme.spacing.xs,
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.danger,
  },
});
