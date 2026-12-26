/**
 * Fees (stack screen): invoices + payments for the child selected on the
 * Overview tab. GET /api/v1/portal/fees?studentId=… (the API enforces
 * isChildOfParent — anything else returns 403 FORBIDDEN).
 * Summary header (total outstanding) + invoice list + payments list, with
 * loading skeleton, error retry, empty states and pull-to-refresh.
 */
import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useT } from '@/i18n';
import { useChildSelection, useSummaryContext } from '@/lib/app-providers';
import { useFees } from '@/lib/use-summary';
import { apiErrorText } from '@/lib/errors';
import { rowDir, textDir } from '@/lib/rtl';
import { formatDateTime, formatMoney, initialsOf, localizedText } from '@/lib/summary-utils';
import {
  invoiceStatusKey,
  invoiceStatusTone,
  outstandingTotal,
  paymentMethodKey,
} from '@/lib/fees-utils';
import {
  Avatar,
  BackHeader,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  StaleNotice,
  Pill,
  Screen,
  SectionTitle,
  Skeleton,
} from '@/components/ui';
import { Redirect } from 'expo-router';
import { useAuth } from '@/lib/auth-context';
import { theme } from '@/theme';

export default function FeesScreen() {
  const { t, locale, isRTL } = useT();
  const summary = useSummaryContext();
  const childSelection = useChildSelection();
  const fees = useFees(childSelection.selectedStudentId);
  const { status } = useAuth();
  // M4: end the session on every screen — a dead session goes back to
  // sign-in instead of staying open with errors (same guards as the student app).
  if (status === 'anon') return <Redirect href="/login" />;
  if (status === 'pendingMfa') return <Redirect href="/mfa" />;
  if (status === 'notParent') return <Redirect href="/not-parent" />;


  const children = summary.data?.children ?? [];

  const renderBody = () => {
    if (summary.loading && !summary.data) {
      return <FeesSkeleton />;
    }
    if (summary.error && !summary.data) {
      return (
        <ErrorState
          message={apiErrorText(summary.error, t)}
          onRetry={() => void summary.refresh()}
        />
      );
    }
    if (children.length === 0) {
      return (
        <EmptyState icon="users" title={t('overview.noChildren')} hint={t('overview.noChildrenHint')} />
      );
    }

    return (
      <View style={styles.stack}>
        {summary.stale && summary.data ? <StaleNotice /> : null}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[styles.chipsRow, rowDir(isRTL)]}
        >
          {children.map((entry, index) => (
            <Chip
              key={entry.studentId}
              label={localizedText(entry.fullName, entry.fullNameAr, locale)}
              sublabel={entry.studentNo}
              initials={initialsOf(localizedText(entry.fullName, entry.fullNameAr, locale))}
              selected={index === childSelection.selectedIndex}
              onPress={() => childSelection.setSelectedIndex(index)}
            />
          ))}
        </ScrollView>
        {renderFees()}
      </View>
    );
  };

  const renderFees = () => {
    if (fees.loading && !fees.data) {
      return <FeesSkeleton />;
    }
    if (fees.error && !fees.data) {
      return <ErrorState message={apiErrorText(fees.error, t)} onRetry={() => void fees.refresh()} />;
    }
    const data = fees.data;
    if (!data) return null;
    const invoices = data.invoices;
    const payments = data.payments;
    const outstanding = outstandingTotal(invoices);

    return (
      <View style={styles.sectionStack}>
        {fees.stale ? <StaleNotice /> : null}
        <Card>
          <Text style={[styles.statLabel, textDir(isRTL)]}>{t('fees.outstanding')}</Text>
          <View style={[rowDir(isRTL), styles.balanceRow]}>
            <Text
              style={[
                styles.balanceValue,
                { color: outstanding > 0 ? theme.colors.danger : theme.colors.success },
              ]}
            >
              {formatMoney(outstanding)}
            </Text>
            <Text style={styles.balanceCurrency}>{t('money.currency')}</Text>
          </View>
        </Card>

        <Card>
          <SectionTitle>{t('fees.invoices')}</SectionTitle>
          {invoices.length === 0 ? (
            <EmptyState icon="file-text" title={t('fees.noInvoices')} hint={t('fees.noInvoicesHint')} />
          ) : (
            <View style={styles.listStack}>
              {invoices.map((invoice) => (
                <InvoiceRow
                  key={invoice.id}
                  invoice={invoice}
                  locale={locale}
                  isRTL={isRTL}
                />
              ))}
            </View>
          )}
        </Card>

        <Card>
          <SectionTitle>{t('fees.payments')}</SectionTitle>
          {payments.length === 0 ? (
            <Text style={[styles.emptyInline, textDir(isRTL)]}>{t('fees.noPayments')}</Text>
          ) : (
            <View style={styles.listStack}>
              {payments.map((payment) => (
                <PaymentRow key={payment.id} payment={payment} locale={locale} isRTL={isRTL} />
              ))}
            </View>
          )}
        </Card>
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
            refreshing={fees.refreshing}
            onRefresh={() => void fees.refresh()}
            tintColor={theme.colors.primary}
            colors={[theme.colors.primary, theme.colors.accent]}
          />
        }
      >
        <BackHeader title={t('fees.title')} />
        {renderBody()}
      </ScrollView>
    </Screen>
  );
}

// ------------------------------------------------------------- row pieces

function InvoiceRow({
  invoice,
  locale,
  isRTL,
}: {
  invoice: {
    id: string;
    invoiceNo: string;
    issueDate: string | null;
    dueDate: string | null;
    total: number;
    paid: number;
    balance: number;
    status: string;
  };
  locale: 'en' | 'ar';
  isRTL: boolean;
}) {
  const { t } = useT();
  const statusKey = invoiceStatusKey(invoice.status);
  const statusLabel = statusKey ? t(statusKey) : invoice.status || '—';
  const balanceColor =
    invoice.balance > 0
      ? theme.colors.danger
      : invoice.paid > 0
        ? theme.colors.success
        : theme.colors.ink;

  return (
    <View style={styles.invoiceRow}>
      <View style={[rowDir(isRTL), styles.invoiceTopRow]}>
        <Text style={[styles.invoiceNo, textDir(isRTL)]}>{invoice.invoiceNo}</Text>
        <Pill label={statusLabel} tone={invoiceStatusTone(invoice.status)} />
      </View>
      <Text style={[styles.invoiceDates, textDir(isRTL)]}>
        {[
          `${t('fees.issuedOn')} ${formatDateTime(invoice.issueDate, locale)}`,
          invoice.dueDate ? `${t('fees.dueOn')} ${formatDateTime(invoice.dueDate, locale)}` : '',
        ]
          .filter(Boolean)
          .join(' · ')}
      </Text>
      <View style={[rowDir(isRTL), styles.moneyRow]}>
        <View style={styles.moneyCell}>
          <Text style={styles.moneyLabel}>{t('fees.total')}</Text>
          <Text style={[styles.moneyValue, textDir(isRTL)]}>{formatMoney(invoice.total)}</Text>
        </View>
        <View style={styles.moneyCell}>
          <Text style={styles.moneyLabel}>{t('fees.paid')}</Text>
          <Text style={[styles.moneyValue, styles.moneyPaid, textDir(isRTL)]}>
            {formatMoney(invoice.paid)}
          </Text>
        </View>
        <View style={styles.moneyCell}>
          <Text style={styles.moneyLabel}>{t('fees.balance')}</Text>
          <Text style={[styles.moneyValue, { color: balanceColor }, textDir(isRTL)]}>
            {formatMoney(invoice.balance)}
          </Text>
        </View>
      </View>
    </View>
  );
}

function PaymentRow({
  payment,
  locale,
  isRTL,
}: {
  payment: {
    id: string;
    receiptNo: string;
    amount: number;
    method: string;
    reference: string | null;
    createdAt: string | null;
  };
  locale: 'en' | 'ar';
  isRTL: boolean;
}) {
  const { t } = useT();
  const methodKey = paymentMethodKey(payment.method);
  const methodLabel = methodKey ? t(methodKey) : payment.method || '—';
  return (
    <View style={[rowDir(isRTL), styles.paymentRow]}>
      <Avatar initials={initialsOf(payment.receiptNo)} size={34} />
      <View style={styles.paymentBody}>
        <Text style={[styles.paymentReceipt, textDir(isRTL)]}>
          {t('fees.receipt')} {payment.receiptNo}
        </Text>
        <Text style={[styles.paymentMeta, textDir(isRTL)]}>
          {[
            methodLabel,
            formatDateTime(payment.createdAt, locale),
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
        {payment.reference ? (
          <Text style={[styles.paymentMeta, textDir(isRTL)]}>
            {t('fees.reference')}: {payment.reference}
          </Text>
        ) : null}
      </View>
      <Text style={[styles.paymentAmount, textDir(isRTL)]}>{formatMoney(payment.amount)}</Text>
    </View>
  );
}

function FeesSkeleton() {
  return (
    <View style={styles.stack}>
      <View style={[styles.chipsRow, { flexDirection: 'row' }]}>
        <Skeleton height={52} width={150} />
        <Skeleton height={52} width={150} />
      </View>
      <Card>
        <Skeleton height={14} width="50%" />
        <Skeleton height={34} width="45%" />
      </Card>
      <Card>
        <Skeleton height={18} width="40%" />
        <View style={styles.listStack}>
          <Skeleton height={110} width="100%" radius={theme.radius.control} />
          <Skeleton height={110} width="100%" radius={theme.radius.control} />
        </View>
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
  sectionStack: {
    gap: theme.spacing.lg,
  },
  chipsRow: {
    gap: theme.spacing.sm,
    paddingRight: theme.spacing.lg,
  },
  balanceRow: {
    alignItems: 'flex-end',
    gap: theme.spacing.sm,
    marginTop: theme.spacing.xs,
  },
  balanceValue: {
    fontSize: 28,
    fontWeight: '800',
  },
  balanceCurrency: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.muted,
    marginBottom: 6,
  },
  listStack: {
    gap: theme.spacing.lg,
    marginTop: theme.spacing.xs,
  },
  invoiceRow: {
    gap: theme.spacing.xs,
  },
  invoiceTopRow: {
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.sm,
  },
  invoiceNo: {
    flex: 1,
    fontSize: 14,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  invoiceDates: {
    fontSize: 12,
    color: theme.colors.muted,
  },
  moneyRow: {
    marginTop: theme.spacing.xs,
    gap: theme.spacing.lg,
  },
  moneyCell: {
    minWidth: 72,
  },
  moneyLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.muted,
  },
  moneyValue: {
    fontSize: 14,
    fontWeight: '800',
    color: theme.colors.ink,
    marginTop: 2,
  },
  moneyPaid: {
    color: theme.colors.success,
  },
  paymentRow: {
    gap: theme.spacing.md,
    alignItems: 'flex-start',
  },
  paymentBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  paymentReceipt: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.ink,
  },
  paymentMeta: {
    fontSize: 12,
    color: theme.colors.muted,
  },
  paymentAmount: {
    fontSize: 14,
    fontWeight: '800',
    color: theme.colors.success,
  },
  emptyInline: {
    fontSize: 13,
    color: theme.colors.muted,
    paddingVertical: theme.spacing.md,
  },
  statLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.muted,
  },
});
