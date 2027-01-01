import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Switch,
} from 'react-native';
import { BottomSheetModal } from '../common/BottomSheetModal';
import { AppIcon } from '../icons/AppIcon';
import { CalendarPickerModal } from '../common/CalendarPickerModal';
import {useRequests} from './RequestSheet';
import {openSettlementConfirmation} from '../../services/whatsapp';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { toast } from '../../context/ToastContext';
import { alert } from '../../context/AlertContext';
import { describeApiError } from '../../utils/apiErrors';
import { generateClientTransactionId } from '../../utils/idempotency';
import { decimalInputToPaiseMinor, formatPaise, paiseMinorToDecimal, toPaiseBigInt } from '../../utils/money';
import { getCurrencySymbol } from '../../utils/splitCalculator';
import { balancesAndSettlementsApi } from '../../api/balancesAndSettlements';
import { accountsApi } from '../../api/accounts';
import { Account, AccountType } from '../../api/types';
import {
  GroupDetailView,
  SettlementPaymentMethod,
  SettlementView,
} from '../../api/groupsTypes';
import {
  invalidateAllGroupsFinancialViews,
  useConnections,
  useGroupBalances,
  usePeopleBalances,
} from '../../hooks/useGroupsQueries';
import {
  Avatar,
  BalanceSummaryText,
  GroupsEmptyState,
  GroupsErrorState,
  GroupsLoadingBlock,
  GroupsModalHeader,
  makeSharedGroupStyles,
} from './GroupsSharedUI';
import { MyPaymentControls } from './SharedExpenseModal';

const SETTLEMENT_METHODS: Array<{ key: SettlementPaymentMethod; label: string }> = [
  { key: 'UPI', label: 'UPI' },
  { key: 'CASH', label: 'Cash' },
  { key: 'BANK_TRANSFER', label: 'Bank Transfer' },
  { key: 'CARD', label: 'Card' },
  { key: 'WALLET', label: 'Wallet' },
  { key: 'OTHER', label: 'Other' },
];

// ---------------------------------------------------------------------------
// 1. Overall Balances Modal
// ---------------------------------------------------------------------------

export const OverallBalancesModal: React.FC<{
  visible: boolean;
  onClose: () => void;
  onSelectFriend: (userId: string) => void;
  onSettleUp: (prefill?: { friendUserId: string; amountMinor?: string; currency?: string }) => void;
}> = ({ visible, onClose, onSelectFriend, onSettleUp }) => {
  const { colors: c, isDark } = useTheme();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const { data, isLoading, isError, error, refetch } = usePeopleBalances();
  const byCurrency = data?.totalsByCurrency ?? [];
  const activePeople = useMemo(
    () =>
      (data?.people ?? []).filter((p) =>
        p.balancesByCurrency.some((b) => b.netMinor !== '0'),
      ),
    [data?.people],
  );

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="84%" maxHeight="90%">
      <View style={{ flex: 1 }}>
        <GroupsModalHeader
          title="Overall Balances"
          subtitle="Separated cleanly by currency"
          onBack={onClose}
        />

        <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
          {isLoading && !data ? (
            <GroupsLoadingBlock label="Calculating balances..." />
          ) : isError && !data ? (
            <GroupsErrorState
              message={error?.message || 'Unable to load balances.'}
              onRetry={() => refetch()}
            />
          ) : (
            <>
              {byCurrency.map((cur) => {
                const sym = getCurrencySymbol(cur.currency);
                const isNetPositive = !cur.netMinor.startsWith('-') && cur.netMinor !== '0';
                const isNetNegative = cur.netMinor.startsWith('-');
                return (
                  <View key={cur.currency} style={[s.card, { gap: 12 }]}>
                    <Text style={s.sectionTitle}>{cur.currency} Summary</Text>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      <View>
                        <Text style={{ fontSize: 12, color: c.textMuted }}>Net Balance</Text>
                        <Text
                          style={{
                            fontSize: 22,
                            fontWeight: '800',
                            color: isNetPositive
                              ? c.positive
                              : isNetNegative
                              ? c.negative
                              : c.textPrimary,
                          }}
                        >
                          {formatPaise(cur.netMinor, { currencySymbol: sym, showSign: true })}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 4 }}>
                        <Text style={{ fontSize: 12, color: c.positive, fontWeight: '600' }}>
                          Owed to you: {formatPaise(cur.youAreOwedMinor, { currencySymbol: sym })}
                        </Text>
                        <Text style={{ fontSize: 12, color: c.negative, fontWeight: '600' }}>
                          You owe: {formatPaise(cur.youOweMinor, { currencySymbol: sym })}
                        </Text>
                      </View>
                    </View>
                  </View>
                );
              })}

              <Text style={[s.sectionTitle, { marginTop: 6 }]}>By Person</Text>
              {activePeople.length === 0 ? (
                <GroupsEmptyState
                  icon="CheckCircle2"
                  title="All settled up!"
                  description="You have no outstanding balances with any friends."
                />
              ) : (
                activePeople.map((p) => {
                  const nonZeroBalances = p.balancesByCurrency.filter((b) => b.netMinor !== '0');
                  const firstBal = nonZeroBalances[0];
                  const contextLabel = p.breakdown
                    .map((b) => (b.contextType === 'DIRECT' ? 'Direct' : b.groupName ?? 'Group'))
                    .filter((v, i, arr) => arr.indexOf(v) === i)
                    .slice(0, 3)
                    .join(' · ');

                  return (
                    <TouchableOpacity
                      key={p.counterpartyKey}
                      disabled={!p.userId}
                      onPress={() => {
                        if (!p.userId) return;
                        onClose();
                        onSelectFriend(p.userId);
                      }}
                      style={[
                        s.card,
                        {
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                        },
                      ]}
                      delayPressIn={0}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
                        <Avatar
                          name={p.displayName}
                          avatarUrl={p.avatarUrl}
                          isGuest={p.isGuest}
                          size={40}
                        />
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text style={{ fontSize: 15, fontWeight: '700', color: c.textPrimary }}>
                            {p.displayName}
                            {p.isGuest ? ' (guest)' : ''}
                          </Text>
                          {contextLabel ? (
                            <Text style={{ fontSize: 12, color: c.textMuted }} numberOfLines={1}>
                              {contextLabel}
                            </Text>
                          ) : null}
                        </View>
                      </View>

                      <View style={{ alignItems: 'flex-end', gap: 6 }}>
                        {nonZeroBalances.map((b) => {
                          const dir = b.netMinor.startsWith('-')
                            ? 'YOU_OWE'
                            : b.netMinor === '0'
                              ? 'SETTLED'
                              : 'YOU_ARE_OWED';
                          return (
                            <BalanceSummaryText
                              key={b.currency}
                              amountMinor={b.netMinor}
                              currency={b.currency}
                              direction={dir}
                              compact
                            />
                          );
                        })}
                        {firstBal && p.userId ? (
                          <TouchableOpacity
                            onPress={() => {
                              onClose();
                              onSettleUp({
                                friendUserId: p.userId!,
                                amountMinor: firstBal.netMinor.replace('-', ''),
                                currency: firstBal.currency,
                              });
                            }}
                            style={{
                              paddingHorizontal: 10,
                              paddingVertical: 5,
                              borderRadius: 8,
                              backgroundColor: c.accent,
                            }}
                            delayPressIn={0}
                          >
                            <Text style={{ fontSize: 11, fontWeight: '700', color: c.onAccent }}>
                              Settle Up
                            </Text>
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    </TouchableOpacity>
                  );
                })
              )}
            </>
          )}
        </ScrollView>
      </View>
    </BottomSheetModal>
  );
};

// ---------------------------------------------------------------------------
// 2. Group Balances Modal (Raw vs Simplified + Member Nets)
// ---------------------------------------------------------------------------

export const GroupBalancesModal: React.FC<{
  visible: boolean;
  group: GroupDetailView | null;
  onClose: () => void;
  onSettleDebt: (params: {
    fromUserId: string;
    toUserId: string;
    amountMinor: string;
    currency: string;
  }) => void;
}> = ({ visible, group, onClose, onSettleDebt }) => {
  const { colors: c, isDark } = useTheme();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const { data, isLoading, isError, error, refetch } = useGroupBalances(
    visible && group ? group.id : null,
  );
  const requests=useRequests(),{user:viewer}=useAuth();
  const [showSimplified, setShowSimplified] = useState(true);

  useEffect(() => {
    if (data) setShowSimplified(data.simplifyDebts);
  }, [data]);

  if (!group) return null;

  const debts = showSimplified ? data?.simplifiedBalances ?? [] : data?.rawBalances ?? [];

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="84%" maxHeight="90%">
      <View style={{ flex: 1 }}>
        <GroupsModalHeader
          title="Group Balances"
          subtitle={group.name}
          onBack={onClose}
        />

        <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
          {isLoading ? (
            <GroupsLoadingBlock label="Loading group balances..." />
          ) : isError ? (
            <GroupsErrorState
              message={error?.message || 'Unable to load group balances.'}
              onRetry={() => refetch()}
            />
          ) : (
            <>
              <View style={[s.card, { gap: 8 }]}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 14, fontWeight: '700', color: c.textPrimary }}>
                    Simplified Repayments
                  </Text>
                  <Switch
                    value={showSimplified}
                    onValueChange={setShowSimplified}
                    trackColor={{ false: c.border, true: c.accent }}
                  />
                </View>
                <Text style={{ fontSize: 12, color: c.textMuted, lineHeight: 17 }}>
                  Simplified repayment suggestions minimize transfers without altering the original expense history.
                </Text>
              </View>

              <Text style={s.sectionTitle}>Suggested Repayments</Text>
              {debts.length === 0 ? (
                <GroupsEmptyState
                  icon="CheckCircle2"
                  title="Everyone is settled up"
                  description="No outstanding debts in this group."
                />
              ) : (
                debts.map((d, idx) => {
                  const sym = getCurrencySymbol(d.currency);
                  return (
                    <View
                      key={`${d.fromMemberId}-${d.toMemberId}-${d.currency}-${idx}`}
                      style={[
                        s.card,
                        { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
                      ]}
                    >
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={{ fontSize: 14, fontWeight: '700', color: c.textPrimary }}>
                          {d.fromDisplayName} owes {d.toDisplayName}
                        </Text>
                        <Text style={{ fontSize: 16, fontWeight: '800', color: c.accent }}>
                          {formatPaise(d.amountMinor, { currencySymbol: sym })}
                        </Text>
                      </View>
                      {d.fromUserId&&d.toUserId===viewer?.id&&showSimplified===data?.simplifyDebts&&<TouchableOpacity onPress={()=>requests.open({debtorId:d.fromUserId!,groupId:group.id,currency:d.currency})} style={[s.secondaryBtn, { borderRadius: 999, borderWidth: 1, borderColor: c.border, paddingHorizontal: 14, paddingVertical: 8 }]}><Text style={s.secondaryBtnText}>Request</Text></TouchableOpacity>}
                      {d.fromUserId && d.toUserId ? (
                        <TouchableOpacity
                          onPress={() => {
                            onClose();
                            onSettleDebt({
                              fromUserId: d.fromUserId!,
                              toUserId: d.toUserId!,
                              amountMinor: d.amountMinor,
                              currency: d.currency,
                            });
                          }}
                          style={[s.primaryBtn, { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10 }]}
                          delayPressIn={0}
                        >
                          <Text style={{ color: c.onAccent, fontSize: 12, fontWeight: '700' }}>
                            Settle
                          </Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  );
                })
              )}
            </>
          )}
        </ScrollView>
      </View>
    {requests.sheet}
    </BottomSheetModal>
  );
};

// ---------------------------------------------------------------------------
// 3. Settle Up Modal
// ---------------------------------------------------------------------------

export interface SettleUpPrefill {
  groupId?: string | null;
  fromUserId?: string;
  toUserId?: string;
  amountMinor?: string;
  currency?: string;
}

export const SettleUpModal: React.FC<{
  visible: boolean;
  onClose: () => void;
  prefill?: SettleUpPrefill | null;
}> = ({ visible, onClose, prefill }) => {
  const { colors: c, isDark } = useTheme();
  const { user } = useAuth();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const { data: connectionsData } = useConnections();

  const [selectedFriendId, setSelectedFriendId] = useState<string>('');
  const [direction, setDirection] = useState<'YOU_PAY' | 'THEY_PAY'>('YOU_PAY');
  const [amountInput, setAmountInput] = useState('');
  const [currency, setCurrency] = useState('INR');
  const [settledAt, setSettledAt] = useState<Date>(new Date());
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<SettlementPaymentMethod>('UPI');
  const [notes, setNotes] = useState('');
  const [proofUrl, setProofUrl] = useState('');
  const [ledgerAccounts, setLedgerAccounts] = useState<Account[]>([]);
  const [myPaymentAccountId, setMyPaymentAccountId] = useState('');
  const [myPaymentInstrumentId, setMyPaymentInstrumentId] = useState<string | undefined>();
  const [myPaymentMethod, setMyPaymentMethod] = useState('');
  const [recordMyPayment, setRecordMyPayment] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const defaultLedgerMethod = (account: Account) =>
    account.paymentMethods?.default || account.paymentMethods?.allowed?.[0] ||
    (account.type === AccountType.CASH ? 'CASH' : account.type === AccountType.WALLET ? 'WALLET' : 'UPI');

  useEffect(() => {
    if (!visible) return;
    accountsApi.getAccounts().then((list) => {
      setLedgerAccounts(list);
      const preferred = list.find((a) => a.isDefault) || list.find((a) => a.type === AccountType.CASH) || list[0];
      if (preferred) {
        setMyPaymentAccountId(preferred.id);
        setMyPaymentInstrumentId(undefined);
        setMyPaymentMethod(defaultLedgerMethod(preferred));
      }
    }).catch(() => {});
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    if (prefill) {
      if (prefill.fromUserId && prefill.toUserId && user?.id) {
        if (prefill.fromUserId === user.id) {
          setDirection('YOU_PAY');
          setSelectedFriendId(prefill.toUserId);
        } else {
          setDirection('THEY_PAY');
          setSelectedFriendId(prefill.fromUserId);
        }
      } else if (prefill.toUserId) {
        setSelectedFriendId(prefill.toUserId);
      }
      setAmountInput(prefill.amountMinor ? String(paiseMinorToDecimal(prefill.amountMinor)) : '');
      setCurrency(prefill.currency ?? 'INR');
    } else {
      setAmountInput('');
      setCurrency('INR');
      setDirection('YOU_PAY');
    }
    setSettledAt(new Date());
    setNotes('');
    setProofUrl('');
    setRecordMyPayment(true);
  }, [visible, prefill, user?.id]);

  const connections = connectionsData?.items ?? [];

  const handleSettle = async () => {
    if (submitting || !user?.id) return;
    if (!selectedFriendId) {
      toast.error('Select a person to settle with.', 'Missing Person');
      return;
    }
    const amountMinor = decimalInputToPaiseMinor(amountInput);
    if (toPaiseBigInt(amountMinor) <= 0n) {
      toast.error('Enter an amount greater than zero.', 'Invalid Amount');
      return;
    }

    const fromUserId = direction === 'YOU_PAY' ? user.id : selectedFriendId;
    const toUserId = direction === 'YOU_PAY' ? selectedFriendId : user.id;
    const selectedFriend = connections.find((conn) => conn.userId === selectedFriendId);
    const myPayment = {
      record: recordMyPayment,
      accountId: myPaymentAccountId || undefined,
      paymentInstrumentId: myPaymentInstrumentId,
      paymentMethod: myPaymentMethod || undefined,
      payee: selectedFriend?.displayName || 'Settlement',
      note: notes.trim() || undefined,
    };

    setSubmitting(true);
    try {
      if (prefill?.groupId) {
        await balancesAndSettlementsApi.createSettlement({
          clientRequestId: generateClientTransactionId(),
          groupId: prefill.groupId,
          fromUserId,
          toUserId,
          amountMinor,
          currency,
          settledAt: settledAt.toISOString(),
          paymentMethod,
          notes: notes.trim() || undefined,
          proofUrl: proofUrl.trim() || undefined,
          linkToPersonalTracker: null,
          myPayment,
        });
      } else {
        // No group picked: settle with the person across every group and the
        // direct balance, so a payment never creates a new debt elsewhere.
        const person = await balancesAndSettlementsApi.getPersonBalance(`u:${selectedFriendId}`);
        const netMinor =
          person.balancesByCurrency.find((b) => b.currency === currency)?.netMinor ?? '0';
        const net = BigInt(netMinor);
        if (net === 0n) {
          toast.info(`You and ${person.displayName} are already settled up in ${currency}.`, 'Nothing to settle');
          return;
        }
        if ((direction === 'YOU_PAY') !== net < 0n) {
          toast.error(
            net < 0n
              ? `You owe ${person.displayName}; switch to "You Paid Them".`
              : `${person.displayName} owes you; switch to "They Paid You".`,
            'Check direction',
          );
          return;
        }
        const abs = net < 0n ? -net : net;
        if (toPaiseBigInt(amountMinor) > abs) {
          toast.error(
            `That's more than the ${formatPaise(abs.toString(), { currencySymbol: getCurrencySymbol(currency) })} balance between you.`,
            'Amount too high',
          );
          return;
        }
        await balancesAndSettlementsApi.settleWithPerson({
          clientRequestId: generateClientTransactionId(),
          counterpartyKey: `u:${selectedFriendId}`,
          currency,
          expectedNetMinor: netMinor,
          ...(toPaiseBigInt(amountMinor) === abs ? {} : { amountMinor }),
          paymentMethod,
          settledAt: settledAt.toISOString(),
          notes: notes.trim() || undefined,
          myPayment,
        });
      }
      invalidateAllGroupsFinancialViews(prefill?.groupId ?? undefined, selectedFriendId);
      toast.success('Settlement recorded.', 'Settled Up');
      onClose();
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'record settlement');
      toast.error(message, title);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="84%" maxHeight="90%">
      <View style={{ flex: 1 }}>
        <GroupsModalHeader
          title="Settle Up"
          subtitle="Record an external payment"
          onBack={onClose}
        />

        <ScrollView
          contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 48 }}
          keyboardShouldPersistTaps="handled"
        >
          {/* Disclaimer Banner */}
          <View
            style={{
              padding: 12,
              borderRadius: 12,
              backgroundColor: isDark ? c.midnightSubtle : c.bluePale,
              flexDirection: 'row',
              gap: 8,
              alignItems: 'center',
            }}
          >
            <AppIcon name="CircleAlert" size={16} color={c.accent} />
            <Text style={{ flex: 1, fontSize: 12, color: c.textPrimary, lineHeight: 17 }}>
              Recording a settlement logs an external payment (cash, UPI, bank transfer) and does not transfer funds.
            </Text>
          </View>

          {/* Direction */}
          <View style={[s.card, { gap: 10 }]}>
            <Text style={s.sectionTitle}>Who Paid Whom</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {(['YOU_PAY', 'THEY_PAY'] as const).map((dir) => (
                <TouchableOpacity
                  key={dir}
                  onPress={() => setDirection(dir)}
                  style={{
                    flex: 1,
                    paddingVertical: 10,
                    borderRadius: 10,
                    alignItems: 'center',
                    backgroundColor:
                      direction === dir
                        ? c.accent
                        : isDark
                        ? c.midnightSubtle
                        : c.backgroundSecondary,
                  }}
                  delayPressIn={0}
                >
                  <Text
                    style={{
                      fontSize: 13,
                      fontWeight: '700',
                      color: direction === dir ? c.onAccent : c.textPrimary,
                    }}
                  >
                    {dir === 'YOU_PAY' ? 'You Paid Them' : 'They Paid You'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {connections.length > 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {connections.map((conn) => {
                  const active = selectedFriendId === conn.userId;
                  return (
                    <TouchableOpacity
                      key={conn.userId}
                      onPress={() => setSelectedFriendId(conn.userId)}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 6,
                        paddingHorizontal: 12,
                        paddingVertical: 8,
                        borderRadius: 10,
                        backgroundColor: active
                          ? c.accent
                          : isDark
                          ? c.midnightSubtle
                          : c.backgroundSecondary,
                      }}
                      delayPressIn={0}
                    >
                      <Avatar name={conn.displayName} avatarUrl={conn.avatarUrl} size={22} />
                      <Text
                        style={{
                          fontSize: 13,
                          fontWeight: '600',
                          color: active ? c.onAccent : c.textPrimary,
                        }}
                      >
                        {conn.displayName}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            ) : null}
          </View>

          {/* Amount & Date */}
          <View style={[s.card, { gap: 12 }]}>
            <Text style={s.sectionTitle}>Amount & Date</Text>
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
              <View
                style={{
                  paddingHorizontal: 14,
                  paddingVertical: 12,
                  borderRadius: 12,
                  backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
                }}
              >
                <Text style={{ fontSize: 15, fontWeight: '700', color: c.textPrimary }}>
                  {currency} ({getCurrencySymbol(currency)})
                </Text>
              </View>
              <TextInput
                value={amountInput}
                onChangeText={setAmountInput}
                placeholder="0.00"
                placeholderTextColor={c.textMuted}
                keyboardType="decimal-pad"
                style={[s.input, { flex: 1, fontSize: 20, fontWeight: '700' }]}
              />
            </View>

            <TouchableOpacity
              onPress={() => setCalendarOpen(true)}
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                padding: 12,
                borderRadius: 12,
                backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
              }}
              delayPressIn={0}
            >
              <Text style={{ fontSize: 14, fontWeight: '600', color: c.textPrimary }}>
                {settledAt.toLocaleDateString('en-IN', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })}
              </Text>
              <Text style={{ fontSize: 12, color: c.accent, fontWeight: '600' }}>Change Date</Text>
            </TouchableOpacity>
          </View>

          {/* Payment Method & Notes */}
          <View style={[s.card, { gap: 12 }]}>
            <Text style={s.sectionTitle}>Payment Method</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {SETTLEMENT_METHODS.map((m) => (
                <TouchableOpacity
                  key={m.key}
                  onPress={() => setPaymentMethod(m.key)}
                  style={{
                    paddingHorizontal: 12,
                    paddingVertical: 7,
                    borderRadius: 10,
                    backgroundColor:
                      paymentMethod === m.key
                        ? c.accent
                        : isDark
                        ? c.midnightSubtle
                        : c.backgroundSecondary,
                  }}
                  delayPressIn={0}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: paymentMethod === m.key ? c.onAccent : c.textPrimary,
                    }}
                  >
                    {m.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="Notes (optional)"
              placeholderTextColor={c.textMuted}
              style={s.input}
            />
            <TextInput
              value={proofUrl}
              onChangeText={setProofUrl}
              placeholder="Payment proof reference / URL (optional)"
              placeholderTextColor={c.textMuted}
              style={s.input}
              autoCapitalize="none"
            />

            <MyPaymentControls
              accounts={ledgerAccounts}
              accountId={myPaymentAccountId}
              onAccountChange={(account) => {
                setMyPaymentAccountId(account.id);
                setMyPaymentInstrumentId(undefined);
                setMyPaymentMethod(defaultLedgerMethod(account));
              }}
              paymentMethod={myPaymentMethod}
              onPaymentMethodChange={setMyPaymentMethod}
              paymentInstrumentId={myPaymentInstrumentId}
              onPaymentInstrumentChange={setMyPaymentInstrumentId}
              record={recordMyPayment}
              onRecordChange={setRecordMyPayment}
              directionLabel={direction === 'YOU_PAY' ? 'Paid from' : 'Received into'}
            />

          </View>

          <TouchableOpacity
            onPress={handleSettle}
            disabled={submitting}
            style={[s.primaryBtn, submitting && { opacity: 0.6 }]}
            delayPressIn={0}
          >
            <Text style={s.primaryBtnText}>{submitting ? 'Recording...' : 'Record Settlement'}</Text>
          </TouchableOpacity>
        </ScrollView>

        <CalendarPickerModal
          visible={calendarOpen}
          selectedDate={settledAt}
          minDate={new Date(2020, 0, 1)}
          maxDate={new Date()}
          onSelectDate={(d) => {
            setSettledAt(d);
            setCalendarOpen(false);
          }}
          onClose={() => setCalendarOpen(false)}
        />
      </View>
    </BottomSheetModal>
  );
};

// ---------------------------------------------------------------------------
// 4. Settlement Detail Modal
// ---------------------------------------------------------------------------

export const SettlementDetailModal: React.FC<{
  visible: boolean;
  settlement: SettlementView | null;
  onClose: () => void;
}> = ({ visible, settlement, onClose }) => {
  const { colors: c, isDark } = useTheme();
  const { user } = useAuth();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const [busy, setBusy] = useState(false);

  if (!settlement) return null;
  const sym = getCurrencySymbol(settlement.currency);
  const isReceiver = Boolean(user?.id && settlement.toUserId === user.id);

  const handleVerify = async (action: 'CONFIRM' | 'REJECT') => {
    if (action === 'REJECT') {
      const ok = await alert.confirm({
        title: 'Payment not received?',
        message:
          'This will mark the settlement as pending again and notify the sender to re-verify the payment.',
        confirmText: 'Reject & Re-verify',
        cancelText: 'Cancel',
        type: 'danger',
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      const result=await balancesAndSettlementsApi.verifySettlement(
        settlement.id,
        action,
        action === 'REJECT' ? 'Receiver could not verify payment receipt' : undefined,
      );
      invalidateAllGroupsFinancialViews(settlement.groupId ?? undefined);
      if (action === 'CONFIRM') {
        toast.success('Payment verified and confirmed!', 'Verified');
        const paid=result.settlement;
        if(result.verification==='CONFIRMED'&&!paid.isReversed&&paid.fromUserId&&await alert.confirm({title:'Share confirmation?',message:'Prepare a receipt for '+paid.fromDisplayName+'?',confirmText:'Share',cancelText:'Done',type:'info'})){
          const person=await balancesAndSettlementsApi.getPersonBalance('u:'+paid.fromUserId);
          const remaining=person.breakdown.filter(item=>item.groupId===paid.groupId&&item.currency===paid.currency).reduce((sum,item)=>sum+BigInt(item.netMinor),0n);
          await openSettlementConfirmation({recipientFirstName:paid.fromDisplayName,formattedAmount:formatPaise(paid.amountMinor,{currencySymbol:sym}),groupName:paid.groupName,formattedDate:new Date(paid.settledAt).toLocaleDateString(),remainingFormattedAmount:remaining===0n?null:(remaining<0n?'I owe you ':'')+formatPaise((remaining<0n?-remaining:remaining).toString(),{currencySymbol:sym})});
        }
      } else {
        toast.info('Marked pending — sender notified to re-verify.', 'Pending Re-verification');
      }
      onClose();
    } catch (err: any) {
      const { title, message } = describeApiError(
        err,
        action === 'CONFIRM' ? 'verify payment' : 'reject payment',
      );
      toast.error(message, title);
    } finally {
      setBusy(false);
    }
  };

  const handleReverse = async () => {
    const ok = await alert.confirm({
      title: 'Reverse Settlement?',
      message: 'This will restore the previous balance between both parties.',
      confirmText: 'Reverse',
      cancelText: 'Cancel',
      type: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await balancesAndSettlementsApi.reverseSettlement(settlement.id, 'User requested reversal');
      invalidateAllGroupsFinancialViews(settlement.groupId ?? undefined);
      toast.info('Settlement reversed.', 'Reversed');
      onClose();
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'reverse settlement');
      toast.error(message, title);
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="84%" maxHeight="90%">
      <View style={{ flex: 1 }}>
        <GroupsModalHeader title="Settlement Details" onBack={onClose} />
        <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
          <View style={[s.card, { alignItems: 'center', gap: 8, paddingVertical: 20 }]}>
            <Text style={{ fontSize: 14, fontWeight: '600', color: c.textMuted }}>
              {settlement.fromDisplayName} paid {settlement.toDisplayName}
            </Text>
            <Text style={{ fontSize: 28, fontWeight: '800', color: c.positive }}>
              {formatPaise(settlement.amountMinor, { currencySymbol: sym })}
            </Text>
            <Text style={{ fontSize: 12, color: c.textMuted }}>
              {new Date(settlement.settledAt).toLocaleDateString('en-IN', {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              })}{' '}
              • {settlement.paymentMethod}
            </Text>
            {settlement.isReversed ? (
              <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, backgroundColor: c.negativeBg }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: c.negative }}>Reversed</Text>
              </View>
            ) : null}
          </View>

          {settlement.notes ? (
            <View style={[s.card, { gap: 4 }]}>
              <Text style={s.sectionTitle}>Notes</Text>
              <Text style={{ fontSize: 14, color: c.textPrimary }}>{settlement.notes}</Text>
            </View>
          ) : null}

          {!settlement.isReversed && isReceiver ? (
            <View style={{ gap: 10 }}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: c.textMuted, textAlign: 'center' }}>
                Did you receive this payment from {settlement.fromDisplayName}?
              </Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TouchableOpacity
                  onPress={() => handleVerify('CONFIRM')}
                  disabled={busy}
                  activeOpacity={0.84}
                  style={{
                    flex: 1,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    paddingVertical: 12,
                    borderRadius: 999,
                    backgroundColor: isDark ? 'rgba(74, 222, 128, 0.16)' : '#E8F7F0',
                    borderWidth: 1,
                    borderColor: isDark ? 'rgba(74, 222, 128, 0.38)' : '#BFE8D6',
                  }}
                  delayPressIn={0}
                >
                  <AppIcon name="Check" size={16} color={isDark ? '#4ADE80' : '#059669'} strokeWidth={2.6} />
                  <Text style={{ fontSize: 13.5, fontWeight: '800', color: isDark ? '#4ADE80' : '#065F46' }}>
                    {busy ? 'Saving...' : 'Confirm Received'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => handleVerify('REJECT')}
                  disabled={busy}
                  activeOpacity={0.84}
                  style={{
                    flex: 1,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    paddingVertical: 12,
                    borderRadius: 999,
                    backgroundColor: isDark ? 'rgba(248, 113, 113, 0.14)' : '#FEF2F2',
                    borderWidth: 1,
                    borderColor: isDark ? 'rgba(248, 113, 113, 0.34)' : '#FECACA',
                  }}
                  delayPressIn={0}
                >
                  <AppIcon name="X" size={16} color={isDark ? '#FCA5A5' : '#DC2626'} strokeWidth={2.4} />
                  <Text style={{ fontSize: 13.5, fontWeight: '700', color: isDark ? '#FCA5A5' : '#B91C1C' }}>
                    Not Received
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : !settlement.isReversed ? (
            <TouchableOpacity onPress={handleReverse} disabled={busy} style={s.secondaryBtn} delayPressIn={0}>
              <AppIcon name="RotateCcw" size={16} color={c.negative} />
              <Text style={[s.secondaryBtnText, { color: c.negative }]}>
                {busy ? 'Reversing...' : 'Reverse Settlement'}
              </Text>
            </TouchableOpacity>
          ) : null}
        </ScrollView>
      </View>
    </BottomSheetModal>
  );
};
