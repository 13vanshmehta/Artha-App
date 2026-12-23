import React, { useEffect, useState, useRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Dimensions,
  Easing,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  paymentRequestsApi as api,
  PaymentRequestView,
  PaymentReminderView,
} from '../../api/paymentRequests';
import { sharedExpensesApi } from '../../api/sharedExpenses';
import { AppIcon } from '../icons/AppIcon';
import { useTheme } from '../../context/ThemeContext';
import { useAlert } from '../../context/AlertContext';
import { toast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { BottomSheetModal } from '../common/BottomSheetModal';
import {
  Avatar,
  GroupsModalHeader,
  makeSharedGroupStyles,
} from './GroupsSharedUI';
import { formatPaise } from '../../utils/money';
import { getCurrencySymbol } from '../../utils/splitCalculator';
import {
  buildUpiPayUrl,
  canPayWithUpi,
  minorToUpiAmount,
} from '../../utils/upi';
import {
  buildPaymentReminderMessage,
  openWhatsApp,
  shareMessage,
  copyMessage,
} from '../../services/whatsapp';
import { buildPaymentRequestMessage } from '../../utils/upi';

type Scope =
  | Parameters<typeof api.create>[0]
  | { token: string }
  | { id: string };
type AnchorRect = {
  x: number;
  y: number;
  width?: number;
  height?: number;
} | null;
export function useRequests() {
  const [state, setState] = useState<{ scope: Scope; anchor: AnchorRect } | null>(null);
  const open = React.useCallback((scope: Scope, anchor?: AnchorRect) => {
    setState({ scope, anchor: anchor ?? null });
  }, []);
  const close = React.useCallback(() => setState(null), []);
  return {
    open,
    isOpen: Boolean(state),
    sheet: state ? (
      <RequestSheet
        scope={state.scope}
        anchor={state.anchor}
        close={close}
      />
    ) : null,
  };
}
function RequestSheet({
  scope,
  anchor,
  close,
}: {
  scope: Scope;
  anchor?: AnchorRect;
  close: () => void;
}) {
  const { user } = useAuth(),
    { colors: c, isDark } = useTheme(),
    alert = useAlert(),
    s = makeSharedGroupStyles(c, isDark);
  const [r, set] = useState<PaymentRequestView>(),
    [url, link] = useState(''),
    [error, fail] = useState(''),
    [busy, wait] = useState(false);
  const [, list] = useState<PaymentReminderView[]>([]);
  const lock = useRef(false);
  const mountedRef = useRef(true);
  const closingRef = useRef(false);
  const popAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    mountedRef.current = true;
    closingRef.current = false;
    Animated.timing(popAnim, {
      toValue: 1,
      duration: 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
    return () => {
      mountedRef.current = false;
    };
  }, [popAnim]);
  const dismissAnimated = React.useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    Animated.timing(popAnim, {
      toValue: 0,
      duration: 130,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(() => {
      closingRef.current = false;
      close();
    });
  }, [popAnim, close]);
  const run = async (fn: () => Promise<unknown>) => {
    if (lock.current) return;
    lock.current = true;
    wait(true);
    fail('');
    try {
      await fn();
    } catch (err) {
      if (mountedRef.current) {
        fail(
          err instanceof Error
            ? err.message
            : 'Unable to load request. Please retry.',
        );
      }
    } finally {
      lock.current = false;
      if (mountedRef.current) wait(false);
    }
  };
  const load = React.useCallback(async () => {
    if ('debtorId' in scope) {
      const created = await api.create(scope);
      const req = created.paymentRequest;
      const amtLabel = formatPaise(req.amountMinor, {
        currencySymbol: getCurrencySymbol(req.currency),
      });
      const text = buildPaymentRequestMessage({
        requesterName: req.creditor?.displayName ?? user?.displayName ?? 'Me',
        requesterUpiId: req.creditor?.upiId ?? user?.upiId,
        amountLabel: amtLabel,
        amountMinor: req.amountMinor,
        currency: req.currency,
        context: req.contextLabel ?? undefined,
      });
      try {
        await sharedExpensesApi.sendPaymentReminder({
          targetUserId: req.debtorId,
          groupId: req.groupId ?? undefined,
          currency: req.currency,
          amountMinor: req.amountMinor,
          message: text,
        });
      } catch {
        // Do not block native Share sheet if notification cooldown is active.
      }
      await shareMessage(text, 'Payment request');
      close();
      return;
    }
    const data =
      'token' in scope
        ? await api.getByToken(scope.token)
        : await api.getById(scope.id);
    if (!mountedRef.current) return;
    set(data.paymentRequest);
    const rem = await api.listReminders(data.paymentRequest.id);
    if (!mountedRef.current) return;
    list(rem.reminders);
  }, [scope, user?.displayName, user?.upiId, close]);
  useEffect(() => {
    void run(load);
  }, [load]);
  const button = (
    label: string,
    fn: () => Promise<unknown>,
    primary = false,
  ) => (
    <TouchableOpacity
      key={label}
      disabled={busy}
      onPress={() => run(fn)}
      style={primary ? s.primaryBtn : s.secondaryBtn}
    >
      <Text style={primary ? s.primaryBtnText : s.secondaryBtnText}>
        {label}
      </Text>
    </TouchableOpacity>
  );
  const body = { color: c.textSecondary },
    money = (value: string) =>
      formatPaise(value, { currencySymbol: getCurrencySymbol(r?.currency) });
  const creditor = r?.creditorId === user?.id,
    other = creditor ? r?.debtor : r?.creditor;
  const isCreditorDropdown = 'debtorId' in scope;
  const debtorPhone =
    creditor && r?.debtor?.phoneVerified && r?.debtor?.phoneNumber
      ? r.debtor.phoneNumber
      : null;
  const hasVerifiedWhatsApp = Boolean(debtorPhone);

  const shareText = r
    ? buildPaymentRequestMessage({
        requesterName: r.creditor?.displayName ?? user?.displayName ?? 'Me',
        requesterUpiId: r.creditor?.upiId ?? user?.upiId,
        amountLabel: money(r.amountMinor),
        amountMinor: r.amountMinor,
        currency: r.currency,
        context: r.contextLabel ?? undefined,
      })
    : '';

  const whatsappText = r
    ? buildPaymentReminderMessage({
        tone: 'FRIENDLY',
        formattedAmount: money(r.amountMinor),
        recipientFirstName: r.debtor?.displayName,
        creditorName: r.creditor?.displayName ?? user?.displayName ?? 'me',
        groupName: !r.expenseId ? r.contextLabel : null,
        expenseName: r.expenseId ? r.contextLabel : null,
        includeDetails: true,
        includePaymentLink: Boolean(url),
        paymentUrl: url || undefined,
      })
    : '';

  const handleRequestViaNotificationAndShare = async () => {
    if (!r) return;
    try {
      await sharedExpensesApi.sendPaymentReminder({
        targetUserId: r.debtorId,
        groupId: r.groupId ?? undefined,
        currency: r.currency,
        amountMinor: r.amountMinor,
        message: shareText,
      });
    } catch {
      // Do not block the Share sheet if a recent notification cooldown is active.
    }
    await shareMessage(shareText, 'Payment request');
    close();
  };

  const handleRequestViaWhatsApp = async () => {
    if (!r || !debtorPhone) return;
    const { reminder } = await api.createReminder(r.id, {
      channel: 'WHATSAPP',
      tone: 'FRIENDLY',
    });
    const res = await openWhatsApp(debtorPhone, whatsappText);
    if (!res.ok) {
      await api
        .updateReminderStatus(r.id, reminder.id, 'FAILED')
        .catch(() => {});
      throw new Error(res.message || 'Could not open WhatsApp.');
    }
    await api
      .updateReminderStatus(r.id, reminder.id, 'WHATSAPP_OPENED')
      .catch(() => {});
    close();
  };
  const fresh = async () => {
    const latest = (await api.getById(r!.id)).paymentRequest;
    set(latest);
    if (latest.status !== 'ACTIVE' || latest.paidReportedAt)
      throw new Error('Review the updated request.');
    return latest;
  };
  const copy = async (value: string) => {
    if (!(await copyMessage(value))) throw new Error('Clipboard unavailable');
    Alert.alert('Copied');
  };
  if (isCreditorDropdown) {
    return null;
  }

  return (
    <BottomSheetModal
      visible
      onClose={close}
      height={creditor ? 'auto' : '86%'}
      maxHeight="86%"
    >
      <GroupsModalHeader title="Request payment" onBack={close} />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: 14, padding: 18, paddingBottom: 28 }}
      >
        {busy && <ActivityIndicator />}
        {!!error && <Text style={{ color: c.negative, textAlign: 'center' }}>{error}</Text>}
        {!r && !busy && button('Retry', load)}
        {r && (
          <>
            <View style={{ alignItems: 'center', gap: 6, paddingBottom: 4 }}>
              <Avatar
                size={52}
                name={other?.displayName ?? ''}
                avatarUrl={other?.avatarUrl}
              />
              <Text style={[s.sectionTitle, { textAlign: 'center' }]}>
                {other?.displayName}
                {r.contextLabel ? ` · ${r.contextLabel}` : ''}
              </Text>
              <Text
                style={{
                  color: c.textPrimary,
                  fontSize: 30,
                  fontWeight: '800',
                  letterSpacing: -0.5,
                }}
              >
                {money(r.amountMinor)}
              </Text>
              {r.status !== 'ACTIVE' ? (
                <Text style={body}>
                  {r.status === 'SUPERSEDED'
                    ? 'Balance changed. Open Groups for the latest amount.'
                    : r.status === 'SETTLED'
                    ? 'Already settled'
                    : r.status}
                </Text>
              ) : null}
            </View>
            {r.status === 'ACTIVE' &&
              (r.paidReportedAt ? (
                <View style={{ gap: 10 }}>
                  <Text style={[body, { textAlign: 'center' }]}>
                    {creditor
                      ? `${other?.displayName ?? 'They'} said they paid ${money(r.amountMinor)}. Confirm if you received it.`
                      : `We have asked ${other?.displayName ?? 'them'} to confirm your payment.`}
                  </Text>
                  {creditor ? (
                    <>
                      {button(
                        'Confirm & settle',
                        async () => {
                          const ok = await alert.confirm({
                            title: 'Confirm payment received?',
                            message: `Confirm you received ${money(r.amountMinor)} from ${other?.displayName ?? 'them'}. This will settle the balance.`,
                            confirmText: 'Confirm & settle',
                            cancelText: 'Cancel',
                            type: 'info',
                          });
                          if (!ok) return;
                          const { balancesAndSettlementsApi } = await import('../../api/balancesAndSettlements');
                          const { generateClientTransactionId } = await import('../../utils/idempotency');
                          const { invalidateAllGroupsFinancialViews } = await import('../../hooks/useGroupsQueries');
                          const counterpartyKey = `u:${r.debtorId}`;
                          const personRes = await balancesAndSettlementsApi.getPersonBalance(counterpartyKey);
                          const entry = personRes.balancesByCurrency.find((b) => b.currency === r.currency);
                          const net = BigInt(entry?.netMinor ?? '0');
                          if (net > 0n) {
                            await balancesAndSettlementsApi.settleWithPerson({
                              clientRequestId: generateClientTransactionId(),
                              counterpartyKey,
                              currency: r.currency,
                              expectedNetMinor: net.toString(),
                              ...(BigInt(r.amountMinor) >= net ? {} : { amountMinor: r.amountMinor }),
                              paymentMethod: r.currency === 'INR' ? 'UPI' : 'BANK_TRANSFER',
                              settledAt: new Date().toISOString(),
                            });
                          } else {
                            await api.cancel(r.id).catch(() => {});
                          }
                          invalidateAllGroupsFinancialViews(r.groupId ?? undefined, r.debtorId);
                          toast.success(`Settled ${money(r.amountMinor)} with ${other?.displayName ?? 'them'}.`, 'Payment confirmed');
                          close();
                        },
                        true,
                      )}
                      {button('Not received', async () => {
                        const ok = await alert.confirm({
                          title: 'Payment not received?',
                          message: `Let ${other?.displayName ?? 'them'} know you haven't received ${money(r.amountMinor)} yet.`,
                          confirmText: 'Not received',
                          cancelText: 'Cancel',
                          type: 'warning',
                        });
                        if (!ok) return;
                        await api.dismissPaid(r.id);
                        const { invalidateAllGroupsFinancialViews } = await import('../../hooks/useGroupsQueries');
                        invalidateAllGroupsFinancialViews(r.groupId ?? undefined, r.debtorId);
                        toast.info(`We let ${other?.displayName ?? 'them'} know the payment wasn't received.`, 'Declined');
                        set((await api.getById(r.id)).paymentRequest);
                      })}
                    </>
                  ) : null}
                </View>
              ) : creditor ? (
                <View style={{ gap: 10 }}>
                  {/* Option 1: Request via Notification & Share (previous behavior) */}
                  <TouchableOpacity
                    delayPressIn={0}
                    disabled={busy}
                    activeOpacity={0.78}
                    onPress={() => run(handleRequestViaNotificationAndShare)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 12,
                      paddingHorizontal: 14,
                      paddingVertical: 14,
                      borderRadius: 18,
                      borderWidth: 1,
                      borderColor: isDark ? '#29292C' : '#DCE3F0',
                      backgroundColor: isDark ? '#141416' : '#FFFFFF',
                      opacity: busy ? 0.6 : 1,
                    }}
                  >
                    <View
                      style={{
                        width: 40,
                        height: 40,
                        borderRadius: 13,
                        backgroundColor: isDark
                          ? 'rgba(255,157,67,0.14)'
                          : 'rgba(8,72,135,0.09)',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <AppIcon
                        name="Bell"
                        size={19}
                        color={isDark ? '#FF9D43' : '#084887'}
                      />
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text
                        style={{
                          fontSize: 15,
                          fontWeight: '700',
                          color: c.textPrimary,
                        }}
                      >
                        Request via Notification & Share
                      </Text>
                      <Text style={{ fontSize: 12.5, color: c.textSecondary }}>
                        Notification & Share
                      </Text>
                    </View>
                    <AppIcon
                      name="ChevronRight"
                      size={16}
                      color={isDark ? '#71717A' : '#94A3B8'}
                    />
                  </TouchableOpacity>

                  {/* Option 2: Request via WhatsApp (enabled only when debtor has active verified mobile) */}
                  <TouchableOpacity
                    delayPressIn={0}
                    disabled={busy || !hasVerifiedWhatsApp}
                    activeOpacity={0.78}
                    onPress={() => run(handleRequestViaWhatsApp)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 12,
                      paddingHorizontal: 14,
                      paddingVertical: 14,
                      borderRadius: 18,
                      borderWidth: 1,
                      borderColor: isDark ? '#29292C' : '#DCE3F0',
                      backgroundColor: isDark ? '#141416' : '#FFFFFF',
                      opacity: busy || !hasVerifiedWhatsApp ? 0.48 : 1,
                    }}
                  >
                    <View
                      style={{
                        width: 40,
                        height: 40,
                        borderRadius: 13,
                        backgroundColor: hasVerifiedWhatsApp
                          ? isDark
                            ? 'rgba(34,197,94,0.16)'
                            : '#DCFCE7'
                          : isDark
                          ? '#222226'
                          : '#F1F5F9',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <AppIcon
                        name="MessageSquare"
                        size={19}
                        color={
                          hasVerifiedWhatsApp
                            ? isDark
                              ? '#4ADE80'
                              : '#15803D'
                            : c.textMuted
                        }
                      />
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text
                        style={{
                          fontSize: 15,
                          fontWeight: '700',
                          color: hasVerifiedWhatsApp ? c.textPrimary : c.textMuted,
                        }}
                      >
                        Request via WhatsApp
                      </Text>
                      <Text style={{ fontSize: 12.5, color: c.textSecondary }}>
                        {hasVerifiedWhatsApp
                          ? 'Open WhatsApp chat'
                          : 'Number unavailable · use Share'}
                      </Text>
                    </View>
                    {hasVerifiedWhatsApp ? (
                      <AppIcon
                        name="ChevronRight"
                        size={16}
                        color={isDark ? '#71717A' : '#94A3B8'}
                      />
                    ) : null}
                  </TouchableOpacity>
                </View>
              ) : (
                <>
                  {canPayWithUpi(r.currency, r.creditor?.upiId) ? (
                    <>
                      {button(
                        'Pay via UPI',
                        async () => {
                          const p = await fresh();
                          const vpa = p.creditor?.upiId;
                          if (!vpa || !canPayWithUpi(p.currency, vpa))
                            throw new Error('UPI ID unavailable');
                          try {
                            await Linking.openURL(
                              buildUpiPayUrl({
                                payeeVpa: vpa,
                                payeeName: p.creditor!.displayName,
                                amountMinor: p.amountMinor,
                              }),
                            );
                          } catch {
                            throw new Error(
                              'No compatible UPI app. Copy the details below.',
                            );
                          }
                        },
                        true,
                      )}
                      {button('Copy UPI ID', () => copy(r.creditor!.upiId!))}
                    </>
                  ) : (
                    <Text style={body}>
                      UPI unavailable. Arrange payment directly.
                    </Text>
                  )}
                  {button('Copy amount', () =>
                    copy(minorToUpiAmount(r.amountMinor)),
                  )}
                  {button('I paid · notify recipient', async () => {
                    const ok = await alert.confirm({
                      title: 'Notify recipient you paid?',
                      message: `Let ${r.creditor?.displayName ?? 'them'} know you paid ${money(r.amountMinor)}.`,
                      confirmText: 'Confirm',
                      cancelText: 'Cancel',
                      type: 'info',
                    });
                    if (!ok) return;
                    await fresh();
                    await api.reportPaid(r.id);
                    const { invalidateAllGroupsFinancialViews } = await import('../../hooks/useGroupsQueries');
                    invalidateAllGroupsFinancialViews(r.groupId ?? undefined, r.creditorId);
                    toast.success(
                      `We have asked ${r.creditor?.displayName ?? 'them'} to confirm your payment.`,
                      'Confirmation requested',
                    );
                    set((await api.getById(r.id)).paymentRequest);
                  })}
                  <Text style={body}>
                    Report only after payment. This does not settle the balance.
                  </Text>
                </>
              ))}
            {!creditor && r.status === 'ACTIVE' &&
              button('Refresh balance', async () =>
                set((await api.getById(r.id)).paymentRequest),
              )}
            {!creditor && r.history?.map(h => (
              <Text key={h.settledAt} style={body}>
                Recorded payment · {new Date(h.settledAt).toLocaleDateString()}{' '}
                · {money(h.amountMinor)}
              </Text>
            ))}
          </>
        )}
      </ScrollView>
    </BottomSheetModal>
  );
}
