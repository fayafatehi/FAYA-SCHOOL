/**
 * Compose (stack screen outside the tabs group): new message form.
 * POST /api/v1/messages { recipientId, subject (1-150), body (1-4000) } → 201.
 * Recipients come from GET /api/v1/messages/contacts — the backend canMessage
 * policy restricts parents to linked teachers. Envelope errors (e.g.
 * FORBIDDEN) surface in a banner, never a dead end. On success the app
 * navigates back and the Messages tab switches to the refreshed sent box.
 */
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Redirect, useRouter } from 'expo-router';
import { useT } from '@/i18n';
import { useMessagesContext } from '@/lib/app-providers';
import { useContacts } from '@/lib/use-summary';
import { createMessage } from '@/lib/portal';
import { ApiError } from '@/lib/api-client';
import { apiErrorText } from '@/lib/errors';
import { rowDir, textDir } from '@/lib/rtl';
import { initialsOf } from '@/lib/summary-utils';
import {
  COMPOSE_BODY_MAX,
  COMPOSE_SUBJECT_MAX,
  validateCompose,
  type ComposeFormErrors,
} from '@/lib/message-compose';
import {
  Avatar,
  BackHeader,
  EmptyState,
  ErrorBanner,
  Field,
  Input,
  PrimaryButton,
  Screen,
  Skeleton,
} from '@/components/ui';
import { useAuth } from '@/lib/auth-context';
import { theme } from '@/theme';

export default function MessageComposeScreen() {
  const { t, isRTL } = useT();
  const router = useRouter();
  const contacts = useContacts();
  const messages = useMessagesContext();
  const { status } = useAuth();


  const [recipientId, setRecipientId] = useState<string | null>(null);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [errors, setErrors] = useState<ComposeFormErrors | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // M4/N2: end the session on every screen — a dead session goes back to
  // sign-in instead of staying open with errors. The guards sit BELOW the
  // last hook of the screen (the student app's pattern): standing above the
  // useState calls they threw "Rendered fewer hooks than expected" the moment
  // the session ended.
  if (status === 'anon') return <Redirect href="/login" />;
  if (status === 'pendingMfa') return <Redirect href="/mfa" />;
  if (status === 'notParent') return <Redirect href="/not-parent" />;


  const contactsList = contacts.data ?? [];

  const errorText = (error: unknown): string => {
    if (error instanceof ApiError && error.code === 'FORBIDDEN') {
      return t('messages.forbidden');
    }
    return apiErrorText(error, t);
  };

  const submit = async () => {
    setFormError(null);
    const validation = validateCompose({
      recipientId: recipientId ?? '',
      subject,
      body,
    });
    if (Object.keys(validation).length > 0) {
      setErrors(validation);
      return;
    }
    setErrors(null);
    setSubmitting(true);
    try {
      await createMessage({
        recipientId: recipientId ?? '',
        subject: subject.trim(),
        body: body.trim(),
      });
      // Show the freshly sent message: switch the list to the sent box
      // (a box switch refetches on its own; otherwise refresh in place).
      if (messages.box !== 'sent') {
        messages.setBox('sent');
      } else {
        void messages.refresh();
      }
      router.back();
    } catch (error) {
      setFormError(errorText(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Screen>
      <BackHeader title={t('messages.composeTitle')} />
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.formContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {formError ? <ErrorBanner message={formError} onClose={() => setFormError(null)} /> : null}

        <Field
          label={t('messages.recipient')}
          error={errors?.recipientId ? t(errors.recipientId) : undefined}
        >
          <RecipientPicker
            contacts={contactsList}
            loading={contacts.loading}
            selectedId={recipientId}
            onSelect={setRecipientId}
            emptyTitle={t('messages.noContacts')}
            emptyHint={t('messages.noContactsHint')}
          />
        </Field>

        <Field
          label={t('messages.subject')}
          error={errors?.subject ? t(errors.subject) : undefined}
        >
          <Input
            value={subject}
            onChangeText={setSubject}
            maxLength={COMPOSE_SUBJECT_MAX}
            placeholder={t('messages.subjectPlaceholder')}
          />
          <Text style={styles.counter}>
            {t('common.charCount', { count: subject.length, max: COMPOSE_SUBJECT_MAX })}
          </Text>
        </Field>

        <Field label={t('messages.body')} error={errors?.body ? t(errors.body) : undefined}>
          <Input
            value={body}
            onChangeText={setBody}
            multiline
            maxLength={COMPOSE_BODY_MAX}
            placeholder={t('messages.bodyPlaceholder')}
            style={styles.bodyInput}
          />
          <Text style={styles.counter}>
            {t('common.charCount', { count: body.length, max: COMPOSE_BODY_MAX })}
          </Text>
        </Field>

        <PrimaryButton
          title={submitting ? t('messages.sending') : t('messages.send')}
          onPress={() => void submit()}
          loading={submitting}
          disabled={submitting || contacts.loading}
        />
      </ScrollView>
    </Screen>
  );
}

function RecipientPicker({
  contacts,
  loading,
  selectedId,
  onSelect,
  emptyTitle,
  emptyHint,
}: {
  contacts: Array<{ id: string; name: string; role: string | null }>;
  loading: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
  emptyTitle: string;
  emptyHint: string;
}) {
  const { isRTL } = useT();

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
  if (contacts.length === 0) {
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
          {contacts.map((contact) => {
            const selected = contact.id === selectedId;
            return (
              <Pressable
                key={contact.id}
                onPress={() => onSelect(contact.id)}
                accessibilityRole="button"
                accessibilityLabel={contact.name}
                accessibilityState={{ selected }}
                style={({ pressed }) => [
                  rowDir(isRTL),
                  styles.contactRow,
                  selected && styles.contactRowSelected,
                  { opacity: pressed ? 0.85 : 1 },
                ]}
              >
                <Avatar initials={initialsOf(contact.name)} size={34} />
                <View style={styles.contactBody}>
                  <Text numberOfLines={1} style={[styles.contactName, textDir(isRTL)]}>
                    {contact.name}
                  </Text>
                  {contact.role ? <Text style={styles.contactRole}>{contact.role}</Text> : null}
                </View>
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

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  formContent: {
    padding: theme.spacing.lg,
    gap: theme.spacing.lg,
    paddingBottom: theme.spacing.xxl,
  },
  pickerBox: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.control,
    backgroundColor: theme.colors.paper,
    overflow: 'hidden',
  },
  pickerScroll: {
    maxHeight: 240,
  },
  pickerInner: {
    padding: theme.spacing.sm,
    gap: theme.spacing.sm,
  },
  contactRow: {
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
  contactRowSelected: {
    backgroundColor: theme.colors.primarySoft,
    borderColor: theme.colors.primary,
  },
  contactBody: {
    flex: 1,
    minWidth: 0,
  },
  contactName: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.ink,
  },
  contactRole: {
    fontSize: 11,
    fontWeight: '600',
    color: theme.colors.muted,
    marginTop: 2,
  },
  bodyInput: {
    minHeight: 140,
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
