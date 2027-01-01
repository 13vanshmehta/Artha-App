import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { AccountPageSheetModal } from '../common/AccountPageSheetModal';
import { SkeletonBox } from '../common/Skeleton';
import { AppIcon, AppIconName } from '../icons/AppIcon';
import { CalendarPickerModal } from '../common/CalendarPickerModal';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { toast } from '../../context/ToastContext';
import { alert } from '../../context/AlertContext';
import { describeApiError } from '../../utils/apiErrors';
import { queryClient } from '../../state/queryClient';
import { generateClientTransactionId } from '../../utils/idempotency';
import { isSameLocalDay } from '../../utils/date';
import {
  decimalInputToPaiseMinor,
  formatPaise,
  paiseMinorToDecimal,
  toPaiseBigInt,
} from '../../utils/money';
import {
  calculateAdjustmentSplits,
  calculateEqualSplits,
  calculateExactSplits,
  calculateItemizedSplits,
  calculatePercentageSplits,
  calculateShareSplits,
  formatSplitMethodLabel,
  getCurrencySymbol,
  SplitParticipant,
  validatePayersTotal,
} from '../../utils/splitCalculator';
import { sharedExpensesApi } from '../../api/sharedExpenses';
import { accountsApi } from '../../api/accounts';
import { Account, AccountType, PaymentMethod, TransactionType } from '../../api/types';
import { transactionsApi } from '../../api/transactions';
import {
  ExpenseExtraChargesInput,
  ExpenseItemInput,
  ExpensePayerInput,
  GroupDetailView,
  SharedExpenseView,
  SplitMethod,
} from '../../api/groupsTypes';
import {
  invalidateAllGroupsFinancialViews,
  useConnections,
  useGroupDetail,
  useGroupsList,
} from '../../hooks/useGroupsQueries';
import { useSkeletonTransition } from '../../hooks/useSkeletonTransition';
import { Avatar, GROUP_CATEGORY_META, makeSharedGroupStyles } from './GroupsSharedUI';

export const EXPENSE_CATEGORIES: Array<{ name: string; icon: AppIconName }> = [
  { name: 'Food & Dining', icon: 'Utensils' },
  { name: 'Supplements', icon: 'HeartPulse' },
  { name: 'Health & Medical', icon: 'HeartPulse' },
  { name: 'Groceries', icon: 'ShoppingBag' },
  { name: 'Shopping', icon: 'ShoppingBag' },
  { name: 'Bills & Utilities', icon: 'Zap' },
  { name: 'Other', icon: 'Tag' },
];

const SPLIT_METHODS: SplitMethod[] = [
  SplitMethod.EQUAL,
  SplitMethod.EXACT,
  SplitMethod.PERCENTAGE,
  SplitMethod.SHARES,
  SplitMethod.ADJUSTMENT,
];

const SPLIT_METHOD_LABELS: Record<SplitMethod, string> = {
  [SplitMethod.EQUAL]: 'Equally',
  [SplitMethod.EXACT]: 'Exact',
  [SplitMethod.PERCENTAGE]: 'Percent',
  [SplitMethod.SHARES]: 'Shares',
  [SplitMethod.ADJUSTMENT]: 'Adjust',
  [SplitMethod.ITEMIZED]: 'Itemized',
};

/** The compact account chips used anywhere Artha records money in the personal tracker. */
export const MyPaymentAccountChips: React.FC<{
  accounts: Account[];
  selectedAccountId: string;
  onSelect: (account: Account) => void;
}> = ({ accounts, selectedAccountId, onSelect }) => {
  const { colors: c, isDark } = useTheme();
  const ordered = useMemo(
    () => [...accounts].sort((a, b) => {
      const rank = (account: Account) =>
        account.type === AccountType.CASH ? 0 : account.type === AccountType.BANK ? 1 : account.type === AccountType.WALLET ? 2 : 3;
      return rank(a) - rank(b) || a.name.localeCompare(b.name);
    }),
    [accounts],
  );
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {ordered.map((account) => {
        const selected = selectedAccountId === account.id;
        return (
          <TouchableOpacity
            key={account.id}
            delayPressIn={0}
            activeOpacity={0.8}
            onPress={() => onSelect(account)}
            style={{
              minHeight: 42,
              justifyContent: 'center',
              paddingHorizontal: 12,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: selected ? (isDark ? '#F9AB55' : '#CFE0F2') : c.border,
              backgroundColor: selected ? (isDark ? '#000000' : '#EDF3FA') : (isDark ? '#141416' : '#FFFFFF'),
            }}
          >
            <Text style={{ color: selected ? (isDark ? '#F9AB55' : '#084887') : c.textPrimary, fontSize: 13.5, fontWeight: selected ? '700' : '500' }}>
              {account.name}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  CASH: 'Cash', UPI: 'UPI', DEBIT_CARD: 'Debit card', CREDIT_CARD: 'Credit card',
  BANK_TRANSFER: 'Bank transfer', WALLET: 'Wallet', OTHER: 'Other',
};

function allowedMethodsFor(account: Account | undefined): PaymentMethod[] {
  if (!account) return [];
  if (account.paymentMethods?.allowed?.length) return account.paymentMethods.allowed;
  if (account.type === AccountType.CASH) return [PaymentMethod.CASH];
  if (account.type === AccountType.WALLET) return [PaymentMethod.WALLET, PaymentMethod.UPI];
  if (account.type === AccountType.CREDIT_CARD) return [PaymentMethod.CREDIT_CARD, PaymentMethod.UPI, PaymentMethod.OTHER];
  return [PaymentMethod.UPI, PaymentMethod.DEBIT_CARD, PaymentMethod.BANK_TRANSFER, PaymentMethod.OTHER];
}

export const MyPaymentControls: React.FC<{
  accounts: Account[];
  accountId: string;
  onAccountChange: (account: Account) => void;
  paymentMethod: string;
  onPaymentMethodChange: (method: string) => void;
  paymentInstrumentId?: string;
  onPaymentInstrumentChange?: (id: string | undefined) => void;
  /** Always on: your side is always copied into your tracker. Kept for callers. */
  record?: boolean;
  onRecordChange?: (value: boolean) => void;
  directionLabel: string;
}> = ({
  accounts, accountId, onAccountChange, paymentMethod, onPaymentMethodChange,
  paymentInstrumentId, onPaymentInstrumentChange, directionLabel,
}) => {
  const { colors: c, isDark } = useTheme();
  const selected = accounts.find((a) => a.id === accountId);
  const methods = allowedMethodsFor(selected);
  const instruments = (selected?.paymentInstruments ?? []).filter((i) => !i.isArchived);
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ color: c.textMuted, fontSize: 12.5, fontWeight: '700' }}>{directionLabel}</Text>
      <MyPaymentAccountChips accounts={accounts} selectedAccountId={accountId} onSelect={onAccountChange} />
      {instruments.length > 0 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
          {instruments.map((instrument) => {
            const active = paymentInstrumentId === instrument.id;
            return (
              <TouchableOpacity
                key={instrument.id}
                onPress={() => {
                  onPaymentInstrumentChange?.(instrument.id);
                  onPaymentMethodChange(instrument.method);
                }}
                style={{ paddingHorizontal: 10, paddingVertical: 7, borderRadius: 999, backgroundColor: active ? (isDark ? '#000000' : '#EDF3FA') : c.surfacePressed, borderWidth: 1, borderColor: active ? c.accent : c.border }}
                delayPressIn={0}
              >
                <Text style={{ fontSize: 12, fontWeight: '700', color: active ? c.accent : c.textPrimary }}>{instrument.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}
      {methods.length > 1 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
          {methods.map((method) => {
            const active = paymentMethod === method && !paymentInstrumentId;
            return (
              <TouchableOpacity
                key={method}
                onPress={() => {
                  onPaymentInstrumentChange?.(undefined);
                  onPaymentMethodChange(method);
                }}
                style={{ paddingHorizontal: 10, paddingVertical: 7, borderRadius: 999, backgroundColor: active ? c.accent : c.surfacePressed }}
                delayPressIn={0}
              >
                <Text style={{ fontSize: 12, fontWeight: '700', color: active ? c.onAccent : c.textPrimary }}>{PAYMENT_METHOD_LABELS[method] ?? method}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}
    </View>
  );
};

function firstName(displayName: string): string {
  const cleaned = displayName.replace(/\s*\(You\)\s*$/i, '').trim();
  return cleaned.split(/\s+/)[0] || 'Friend';
}

interface SharedExpenseModalProps {
  visible: boolean;
  onClose: () => void;
  defaultGroup?: GroupDetailView | null;
  defaultDirectFriend?: { userId: string; displayName: string } | null;
  editingExpense?: SharedExpenseView | null;
  isDuplicate?: boolean;
}

export const SharedExpenseModal: React.FC<SharedExpenseModalProps> = ({
  visible,
  onClose,
  defaultGroup,
  defaultDirectFriend,
  editingExpense,
  isDuplicate = false,
}) => {
  const { colors: c, isDark } = useTheme();
  const { user } = useAuth();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const { data: groupsData } = useGroupsList(false);
  const { data: connectionsData } = useConnections();

  const [contextMode, setContextMode] = useState<'GROUP' | 'DIRECT'>('GROUP');
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [selectedFriendId, setSelectedFriendId] = useState<string | null>(null);
  const { data: fetchedGroupDetail, isLoading: groupDetailLoading } = useGroupDetail(
    visible && contextMode === 'GROUP' ? selectedGroupId : null,
  );

  const [title, setTitle] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [amountFocused, setAmountFocused] = useState(false);
  const [currency, setCurrency] = useState('INR');
  const [category, setCategory] = useState('Food & Dining');
  const [occurredAt, setOccurredAt] = useState<Date>(new Date());
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [notes, setNotes] = useState('');
  const [notesOpen, setNotesOpen] = useState(false);
  const [receiptUrl, setReceiptUrl] = useState('');
  const [ledgerAccounts, setLedgerAccounts] = useState<Account[]>([]);
  // Your side of a split always goes into your tracker.
  const recordMyPayment = true;
  const [myPaymentAccountId, setMyPaymentAccountId] = useState('');
  const [myPaymentMethod, setMyPaymentMethod] = useState('');
  const [myPaymentPayee, setMyPaymentPayee] = useState('');
  const [myPaymentNote, setMyPaymentNote] = useState('');

  // Payers
  const [multiplePayers, setMultiplePayers] = useState(false);
  const [singlePayerMemberId, setSinglePayerMemberId] = useState<string>('');
  const [payerAmountsInput, setPayerAmountsInput] = useState<Record<string, string>>({});

  // Participants & Splits
  const [includedMemberIds, setIncludedMemberIds] = useState<string[]>([]);
  const [splitMethod, setSplitMethod] = useState<SplitMethod>(SplitMethod.EQUAL);
  const [exactInputs, setExactInputs] = useState<Record<string, string>>({});
  const [percentInputs, setPercentInputs] = useState<Record<string, string>>({});
  const [shareInputs, setShareInputs] = useState<Record<string, string>>({});
  const [adjustmentInputs, setAdjustmentInputs] = useState<Record<string, string>>({});

  // Itemized (preserved for editing existing itemized expenses)
  const [items, setItems] = useState<
    Array<{ name: string; amountText: string; assignedMemberIds: string[] }>
  >([]);
  const [taxInput, setTaxInput] = useState('');
  const [tipInput, setTipInput] = useState('');
  const [serviceInput, setServiceInput] = useState('');
  const [discountInput, setDiscountInput] = useState('');
  const [extraAllocMode, setExtraAllocMode] = useState<'PROPORTIONAL' | 'EQUAL'>('PROPORTIONAL');

  const [submitting, setSubmitting] = useState(false);
  const [groupDropdownOpen, setGroupDropdownOpen] = useState(false);
  const [friendDropdownOpen, setFriendDropdownOpen] = useState(false);
  const [paidByDropdownOpen, setPaidByDropdownOpen] = useState(false);
  const [splitBetweenDropdownOpen, setSplitBetweenDropdownOpen] = useState(false);

  const contextTransition = useSkeletonTransition(160);
  const splitTransition = useSkeletonTransition(150);

  // Active participants pool from selected group or direct friend
  const activeGroup = useMemo(() => {
    if (defaultGroup && defaultGroup.id === selectedGroupId) return defaultGroup;
    if (fetchedGroupDetail && fetchedGroupDetail.id === selectedGroupId) {
      return fetchedGroupDetail;
    }
    return null;
  }, [defaultGroup, fetchedGroupDetail, selectedGroupId]);

  const avatarByMemberId = useMemo(() => {
    const map = new Map<string, string | null>();
    if (contextMode === 'GROUP' && activeGroup) {
      for (const m of activeGroup.members) {
        map.set(m.userId ?? m.id, m.avatarUrl ?? null);
      }
    }
    if (contextMode === 'DIRECT') {
      if (user?.id) map.set(user.id, user.avatarUrl ?? null);
      if (selectedFriendId) {
        const friend = (connectionsData?.items ?? []).find((f) => f.userId === selectedFriendId);
        map.set(selectedFriendId, friend?.avatarUrl ?? null);
      }
    }
    return map;
  }, [contextMode, activeGroup, selectedFriendId, connectionsData?.items, user?.id, user?.avatarUrl]);

  const allPoolMembers: SplitParticipant[] = useMemo(() => {
    if (contextMode === 'GROUP' && activeGroup) {
      return activeGroup.members.map((m) => ({
        memberId: m.userId ?? m.id,
        userId: m.userId,
        displayName: m.userId === user?.id ? `${m.displayName} (You)` : m.displayName,
      }));
    }
    if (contextMode === 'DIRECT' && selectedFriendId) {
      const friend = (connectionsData?.items ?? []).find((f) => f.userId === selectedFriendId);
      const friendName = friend?.displayName ?? defaultDirectFriend?.displayName ?? 'Friend';
      const myLabel = user?.displayName ? `${user.displayName} (You)` : 'You';
      return [
        {
          memberId: user?.id ?? 'me',
          userId: user?.id,
          displayName: myLabel,
        },
        { memberId: selectedFriendId, userId: selectedFriendId, displayName: friendName },
      ];
    }
    return [];
  }, [contextMode, activeGroup, selectedFriendId, connectionsData?.items, defaultDirectFriend, user]);

  // Initialize form state when modal opens
  useEffect(() => {
    if (!visible) return;
    accountsApi.getAccounts().then((list) => {
      setLedgerAccounts(list);
      const preferred = list.find((a) => a.isDefault) || list.find((a) => a.type === AccountType.CASH) || list[0];
      if (preferred) {
        setMyPaymentAccountId((current) => current || preferred.id);
        setMyPaymentMethod((current) => current || preferred.paymentMethods?.default || (preferred.type === AccountType.CASH ? 'CASH' : preferred.type === AccountType.WALLET ? 'WALLET' : 'UPI'));
      }
    }).catch(() => {});
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    setGroupDropdownOpen(false);
    setFriendDropdownOpen(false);
    setPaidByDropdownOpen(false);
    setSplitBetweenDropdownOpen(false);
    setAmountFocused(false);
    if (editingExpense) {
      const resolveParticipantId = (item: {
        memberId?: string;
        userId?: string | null;
        guestIdentityId?: string | null;
      }) => item.userId ?? item.guestIdentityId ?? item.memberId ?? '';

      const expAny = editingExpense as any;
      const isGroupExpense = Boolean(editingExpense.groupId);
      setContextMode(isGroupExpense ? 'GROUP' : 'DIRECT');
      setSelectedGroupId(editingExpense.groupId);

      const fallbackFriendId =
        editingExpense.directWithUserId ??
        (!isGroupExpense
          ? [...editingExpense.payers, ...editingExpense.splits]
              .map(resolveParticipantId)
              .find((id) => Boolean(id) && id !== user?.id) ?? null
          : null);
      setSelectedFriendId(fallbackFriendId);

      setTitle(isDuplicate ? `${editingExpense.title} (Copy)` : editingExpense.title);
      setAmountInput(String(paiseMinorToDecimal(editingExpense.totalAmountMinor)));
      setCurrency(editingExpense.currency);
      setCategory(expAny.categoryKey || editingExpense.category || 'Food & Dining');
      const rawDate = editingExpense.occurredAt || expAny.expenseDate || editingExpense.createdAt;
      setOccurredAt(isDuplicate ? new Date() : new Date(rawDate));
      const existingNotes = editingExpense.notes ?? '';
      setNotes(existingNotes);
      setNotesOpen(Boolean(existingNotes));
      setReceiptUrl(editingExpense.receiptUrl ?? '');
      setSplitMethod(editingExpense.splitMethod);
      setMultiplePayers(editingExpense.payers.length > 1);
      setSinglePayerMemberId(
        editingExpense.payers[0] ? resolveParticipantId(editingExpense.payers[0]) : '',
      );
      const pMap: Record<string, string> = {};
      editingExpense.payers.forEach((p) => {
        const pid = resolveParticipantId(p);
        if (pid) pMap[pid] = String(paiseMinorToDecimal(p.paidAmountMinor));
      });
      setPayerAmountsInput(pMap);
      setIncludedMemberIds(editingExpense.splits.map(resolveParticipantId).filter(Boolean));

      const eMap: Record<string, string> = {};
      const pctMap: Record<string, string> = {};
      const shMap: Record<string, string> = {};
      const adjMap: Record<string, string> = {};
      editingExpense.splits.forEach((sp) => {
        const pid = resolveParticipantId(sp);
        if (!pid) return;
        eMap[pid] = String(paiseMinorToDecimal(sp.owedAmountMinor));
        if (sp.percentageBps !== undefined) pctMap[pid] = (sp.percentageBps / 100).toFixed(2);
        if (sp.shares !== undefined) shMap[pid] = String(sp.shares);
        if (sp.adjustmentMinor !== undefined) {
          adjMap[pid] = String(paiseMinorToDecimal(sp.adjustmentMinor));
        }
      });
      setExactInputs(eMap);
      setPercentInputs(pctMap);
      setShareInputs(shMap);
      setAdjustmentInputs(adjMap);
    } else {
      if (defaultDirectFriend) {
        setContextMode('DIRECT');
        setSelectedFriendId(defaultDirectFriend.userId);
        setSelectedGroupId(null);
      } else {
        setContextMode('GROUP');
        const gId = defaultGroup?.id ?? groupsData?.groups?.[0]?.id ?? null;
        setSelectedGroupId(gId);
        setCurrency(defaultGroup?.currency ?? groupsData?.groups?.[0]?.currency ?? 'INR');
      }
      setTitle('');
      setAmountInput('');
      setCategory('Food & Dining');
      setOccurredAt(new Date());
      setNotes('');
      setNotesOpen(false);
      setReceiptUrl('');
      setSplitMethod(SplitMethod.EQUAL);
      setMultiplePayers(false);
      setPayerAmountsInput({});
      setExactInputs({});
      setPercentInputs({});
      setShareInputs({});
      setAdjustmentInputs({});
      setItems([]);
      setTaxInput('');
      setTipInput('');
      setServiceInput('');
      setDiscountInput('');
    }
  }, [
    visible,
    editingExpense,
    isDuplicate,
    defaultGroup,
    defaultDirectFriend,
    groupsData?.groups,
    user?.id,
  ]);

  // Sync default included members & payer when pool changes
  useEffect(() => {
    if (allPoolMembers.length === 0) return;
    const validIds = new Set(allPoolMembers.map((m) => m.memberId));
    setIncludedMemberIds((prev) => {
      const kept = prev.filter((id) => validIds.has(id));
      return kept.length > 0 ? kept : allPoolMembers.map((m) => m.memberId);
    });
    if (!singlePayerMemberId || !validIds.has(singlePayerMemberId)) {
      const me = allPoolMembers.find((m) => m.userId === user?.id) ?? allPoolMembers[0];
      setSinglePayerMemberId(me.memberId);
    }
  }, [allPoolMembers, singlePayerMemberId, user?.id]);

  const participants = useMemo(
    () => allPoolMembers.filter((m) => includedMemberIds.includes(m.memberId)),
    [allPoolMembers, includedMemberIds],
  );

  // Itemized calculation
  const itemizedParsedItems: ExpenseItemInput[] = useMemo(
    () =>
      items.map((it) => ({
        name: it.name,
        amountMinor: decimalInputToPaiseMinor(it.amountText),
        assignedMemberIds: it.assignedMemberIds,
      })),
    [items],
  );

  const extraCharges: ExpenseExtraChargesInput = useMemo(
    () => ({
      taxMinor: decimalInputToPaiseMinor(taxInput),
      tipMinor: decimalInputToPaiseMinor(tipInput),
      serviceChargeMinor: decimalInputToPaiseMinor(serviceInput),
      discountMinor: decimalInputToPaiseMinor(discountInput),
      allocationMode: extraAllocMode,
    }),
    [taxInput, tipInput, serviceInput, discountInput, extraAllocMode],
  );

  const itemizedResult = useMemo(
    () => calculateItemizedSplits(participants, itemizedParsedItems, extraCharges),
    [participants, itemizedParsedItems, extraCharges],
  );

  const effectiveTotalMinor =
    splitMethod === SplitMethod.ITEMIZED && toPaiseBigInt(itemizedResult.computedTotalMinor) > 0n
      ? itemizedResult.computedTotalMinor
      : decimalInputToPaiseMinor(amountInput);

  // Compute split preview
  const splitResult = useMemo(() => {
    switch (splitMethod) {
      case SplitMethod.EQUAL:
        return calculateEqualSplits(effectiveTotalMinor, participants);
      case SplitMethod.EXACT: {
        const mapped: Record<string, string> = {};
        participants.forEach((p) => {
          mapped[p.memberId] = decimalInputToPaiseMinor(exactInputs[p.memberId] ?? '0');
        });
        return calculateExactSplits(effectiveTotalMinor, participants, mapped);
      }
      case SplitMethod.PERCENTAGE: {
        const mapped: Record<string, number> = {};
        participants.forEach((p) => {
          const val = parseFloat(percentInputs[p.memberId] ?? '0');
          mapped[p.memberId] = Number.isFinite(val) ? Math.round(val * 100) : 0;
        });
        return calculatePercentageSplits(effectiveTotalMinor, participants, mapped);
      }
      case SplitMethod.SHARES: {
        const mapped: Record<string, number> = {};
        participants.forEach((p) => {
          const val = parseInt(shareInputs[p.memberId] ?? '1', 10);
          mapped[p.memberId] = Number.isFinite(val) ? val : 0;
        });
        return calculateShareSplits(effectiveTotalMinor, participants, mapped);
      }
      case SplitMethod.ADJUSTMENT: {
        const mapped: Record<string, string> = {};
        participants.forEach((p) => {
          mapped[p.memberId] = decimalInputToPaiseMinor(adjustmentInputs[p.memberId] ?? '0');
        });
        return calculateAdjustmentSplits(effectiveTotalMinor, participants, mapped);
      }
      case SplitMethod.ITEMIZED:
        return itemizedResult;
    }
  }, [
    splitMethod,
    effectiveTotalMinor,
    participants,
    exactInputs,
    percentInputs,
    shareInputs,
    adjustmentInputs,
    itemizedResult,
  ]);

  // Compute payers payload
  const payersPayload: ExpensePayerInput[] = useMemo(() => {
    if (!multiplePayers) {
      const p = allPoolMembers.find((m) => m.memberId === singlePayerMemberId);
      if (!p) return [];
      return [
        {
          memberId: p.memberId,
          userId: p.userId ?? null,
          displayName: p.displayName,
          paidAmountMinor: effectiveTotalMinor,
        },
      ];
    }
    return allPoolMembers
      .map((m) => ({
        memberId: m.memberId,
        userId: m.userId ?? null,
        displayName: m.displayName,
        paidAmountMinor: decimalInputToPaiseMinor(payerAmountsInput[m.memberId] ?? '0'),
      }))
      .filter((p) => toPaiseBigInt(p.paidAmountMinor) > 0n);
  }, [multiplePayers, allPoolMembers, singlePayerMemberId, effectiveTotalMinor, payerAmountsInput]);

  const payersValidation = useMemo(
    () => validatePayersTotal(effectiveTotalMinor, payersPayload),
    [effectiveTotalMinor, payersPayload],
  );

  const sym = getCurrencySymbol(currency);
  const totalBig = toPaiseBigInt(effectiveTotalMinor);

  // Live net impact for the signed-in user
  const myNetImpact = useMemo(() => {
    if (totalBig <= 0n || allPoolMembers.length === 0) return null;
    const me = allPoolMembers.find((m) => m.userId === user?.id) ?? null;
    if (!me) return null;
    const myPaid = payersPayload
      .filter((p) => p.memberId === me.memberId)
      .reduce((acc, p) => acc + toPaiseBigInt(p.paidAmountMinor), 0n);
    const myOwed = splitResult.splits
      .filter((sp) => sp.memberId === me.memberId)
      .reduce((acc, sp) => acc + toPaiseBigInt(sp.owedAmountMinor), 0n);
    return myPaid - myOwed;
  }, [totalBig, allPoolMembers, payersPayload, splitResult.splits, user?.id]);
  const currentUserIsPayer = payersPayload.some((p) => p.userId === user?.id && toPaiseBigInt(p.paidAmountMinor) > 0n);

  // Direct split helpers (2-person instant presets)
  const directPair = useMemo(() => {
    if (contextMode !== 'DIRECT' || allPoolMembers.length !== 2) return null;
    const me = allPoolMembers.find((m) => m.userId === user?.id) ?? allPoolMembers[0];
    const friend = allPoolMembers.find((m) => m.memberId !== me.memberId) ?? allPoolMembers[1];
    return { me, friend, friendShort: firstName(friend.displayName) };
  }, [contextMode, allPoolMembers, user?.id]);

  // Direct, one payer, and only the other person owes: not a split, a loan.
  // LENT: they pay it back. PAYMENT: I just paid them for something; nothing comes back.
  const [oneWayKind, setOneWayKind] = useState<'LENT' | 'PAYMENT'>('LENT');
  const oneWay = useMemo(() => {
    if (editingExpense || contextMode !== 'DIRECT' || multiplePayers || !directPair) return null;
    if (participants.length !== 1) return null;
    const payer = allPoolMembers.find((m) => m.memberId === singlePayerMemberId);
    const ower = participants[0];
    if (!payer || payer.memberId === ower.memberId) return null;
    return { iPaid: payer.userId === user?.id, friendShort: directPair.friendShort };
  }, [editingExpense, contextMode, multiplePayers, directPair, participants, allPoolMembers, singlePayerMemberId, user?.id]);
  // If they paid for me it is never "lent": I got no cash, I just owe them.
  const entryKind: 'SPLIT' | 'MONEY_GIVEN' | 'PAID_FOR' | 'PAYMENT' = oneWay
    ? oneWay.iPaid
      ? oneWayKind === 'PAYMENT'
        ? 'PAYMENT'
        : 'MONEY_GIVEN'
      : 'PAID_FOR'
    : 'SPLIT';
  useEffect(() => {
    if (oneWay && splitMethod !== SplitMethod.EQUAL) setSplitMethod(SplitMethod.EQUAL);
  }, [oneWay, splitMethod]);

  const toggleParticipant = (memberId: string) => {
    setIncludedMemberIds((prev) =>
      prev.includes(memberId) ? prev.filter((id) => id !== memberId) : [...prev, memberId],
    );
  };

  const handleAddItem = () => {
    setItems((prev) => [
      ...prev,
      { name: '', amountText: '', assignedMemberIds: participants.map((p) => p.memberId) },
    ]);
  };

  const handleAutoFillMethod = useCallback(() => {
    if (participants.length === 0) return;
    if (splitMethod === SplitMethod.EXACT) {
      const even = calculateEqualSplits(effectiveTotalMinor, participants);
      const next: Record<string, string> = {};
      even.splits.forEach((sp) => {
        next[sp.memberId] = String(paiseMinorToDecimal(sp.owedAmountMinor));
      });
      splitTransition.trigger(() => setExactInputs(next));
    } else if (splitMethod === SplitMethod.PERCENTAGE) {
      const base = Math.floor(10000 / participants.length);
      const rem = 10000 - base * participants.length;
      const next: Record<string, string> = {};
      participants.forEach((p, idx) => {
        const bps = base + (idx === participants.length - 1 ? rem : 0);
        next[p.memberId] = (bps / 100).toFixed(2).replace(/\.00$/, '');
      });
      splitTransition.trigger(() => setPercentInputs(next));
    } else if (splitMethod === SplitMethod.SHARES) {
      const next: Record<string, string> = {};
      participants.forEach((p) => {
        next[p.memberId] = '1';
      });
      splitTransition.trigger(() => setShareInputs(next));
    } else if (splitMethod === SplitMethod.ADJUSTMENT) {
      splitTransition.trigger(() => setAdjustmentInputs({}));
    }
  }, [participants, splitMethod, effectiveTotalMinor, splitTransition]);

  /** "Paid to Jay": only my own expense, paid to them. No balance, nothing owed back. */
  const savePaymentToFriend = async () => {
    if (!myPaymentAccountId) {
      toast.error('Choose the account you paid from.', 'Paid from');
      return;
    }
    const friendName = directPair?.friend.displayName ?? 'Friend';
    const base = {
      clientTransactionId: generateClientTransactionId(),
      type: TransactionType.EXPENSE,
      amount: Number(effectiveTotalMinor) / 100,
      amountMinor: effectiveTotalMinor,
      accountId: myPaymentAccountId,
      paymentMethod: myPaymentMethod || undefined,
      merchant: friendName,
      notes: [title.trim(), notes.trim()].filter(Boolean).join(' · ') || undefined,
      incurredAt: occurredAt.toISOString(),
    };
    setSubmitting(true);
    try {
      try {
        await transactionsApi.createTransaction({ ...base, category });
      } catch (err: any) {
        // The split categories may not match the user's own; save uncategorised then.
        if (err?.errorCode !== 'CATEGORY_NOT_FOUND' && err?.code !== 'CATEGORY_NOT_FOUND') throw err;
        await transactionsApi.createTransaction({ ...base, category: '' });
      }
      queryClient.invalidateQueries(['transactions']);
      queryClient.invalidateQueries(['home']);
      toast.success(`Added to your expenses as paid to ${friendName}.`, 'Saved');
      onClose();
    } catch (err: any) {
      const { title: errTitle, message } = describeApiError(err, 'save this expense');
      toast.error(message, errTitle);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async () => {
    if (submitting) return;
    if (!title.trim()) {
      toast.error('Please enter a description for this expense.', 'Missing Description');
      return;
    }
    if (totalBig <= 0n) {
      toast.error('Enter an amount greater than zero.', 'Invalid Amount');
      return;
    }
    if (contextMode === 'GROUP' && !selectedGroupId) {
      toast.error('Choose a group to split this expense in.', 'Select Group');
      return;
    }
    if (entryKind === 'PAYMENT') {
      await savePaymentToFriend();
      return;
    }
    if (contextMode === 'DIRECT' && !selectedFriendId) {
      toast.error('Choose a friend to split this expense with.', 'Select Friend');
      return;
    }
    if (!payersValidation.isValid) {
      toast.error(payersValidation.error || 'Payer amounts must equal total.', 'Invalid Payers');
      return;
    }
    if (!splitResult.isValid) {
      toast.error(splitResult.errors[0] || 'Check split allocations.', 'Invalid Split');
      return;
    }

    if (!editingExpense && !isDuplicate) {
      setSubmitting(true);
      const dupes = await sharedExpensesApi.findLikelyDuplicates({
        groupId: contextMode === 'GROUP' ? selectedGroupId : null,
        counterpartyUserId: contextMode === 'DIRECT' ? selectedFriendId : null,
        totalAmountMinor: effectiveTotalMinor,
        currency,
        expenseDate: occurredAt.toISOString(),
      });
      setSubmitting(false);
      if (dupes.length > 0) {
        const d = dupes[0];
        const when = new Date(d.expenseDate).toLocaleDateString(undefined, {
          day: 'numeric',
          month: 'short',
        });
        const proceed = await alert.confirm({
          title: 'Possible duplicate',
          message: `${d.createdByName} already added "${d.title}" for ${formatPaise(
            d.totalAmountMinor,
            { currencySymbol: getCurrencySymbol(d.currency) },
          )} on ${when}${dupes.length > 1 ? ` (and ${dupes.length - 1} more like it)` : ''}. Add this one anyway?`,
          confirmText: 'Add anyway',
          cancelText: 'Go back',
          type: 'warning',
        });
        if (!proceed) return;
      }
    }

    setSubmitting(true);
    try {
      const currentUserPaid = payersPayload
        .filter((payer) => payer.userId === user?.id)
        .reduce((sum, payer) => sum + toPaiseBigInt(payer.paidAmountMinor), 0n);
      const payload = {
        groupId: contextMode === 'GROUP' ? selectedGroupId : null,
        directWithUserId: contextMode === 'DIRECT' ? selectedFriendId : null,
        title: title.trim(),
        totalAmountMinor: effectiveTotalMinor,
        currency,
        category,
        occurredAt: occurredAt.toISOString(),
        notes: notes.trim() || undefined,
        receiptUrl: receiptUrl.trim() || undefined,
        payers: payersPayload,
        splitMethod,
        splits: splitResult.splits,
        items: splitMethod === SplitMethod.ITEMIZED ? itemizedParsedItems : undefined,
        extraCharges: splitMethod === SplitMethod.ITEMIZED ? extraCharges : undefined,
        linkToPersonalTracker: null,
        myPayment: currentUserPaid > 0n
          ? {
              record: recordMyPayment,
              accountId: myPaymentAccountId || undefined,
              paymentMethod: myPaymentMethod || undefined,
              payee: myPaymentPayee.trim() || title.trim(),
              note: myPaymentNote.trim() || undefined,
            }
          : undefined,
      };

      if (editingExpense && !isDuplicate) {
        await sharedExpensesApi.updateExpense(editingExpense.id, payload);
        toast.success('Shared expense updated.', 'Saved');
      } else {
        await sharedExpensesApi.createExpense({
          ...payload,
          ...(entryKind !== 'SPLIT' ? { kind: entryKind } : null),
          clientRequestId: generateClientTransactionId(),
        });
        toast.success(
          entryKind === 'MONEY_GIVEN' ? 'Saved as money you lent.' : entryKind === 'PAID_FOR' ? 'Saved. You owe the full amount back.' : 'Shared expense logged.',
          'Added',
        );
      }

      invalidateAllGroupsFinancialViews(
        contextMode === 'GROUP' ? selectedGroupId ?? undefined : undefined,
        contextMode === 'DIRECT' ? selectedFriendId ?? undefined : undefined,
      );
      onClose();
    } catch (err: any) {
      const { title: errTitle, message } = describeApiError(err, 'save shared expense');
      toast.error(message, errTitle);
    } finally {
      setSubmitting(false);
    }
  };

  const canSubmit =
    title.trim().length > 0 &&
    totalBig > 0n &&
    (contextMode === 'GROUP' ? Boolean(selectedGroupId) : Boolean(selectedFriendId)) &&
    payersValidation.isValid &&
    splitResult.isValid &&
    !submitting;

  // Palette matching Artha's dual-theme flagship system
  const cardBg = isDark ? '#141416' : '#FFFFFF';
  const heroBg = isDark ? '#141416' : '#FFFFFF';
  const cardBorder = isDark ? '#29292C' : '#DCE3F0';
  const heroBorder = isDark ? '#36302D' : '#DCE3F0';
  const hairline = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(3,29,68,0.08)';
  const textPrimary = isDark ? '#F8F8FA' : '#031D44';
  const textMuted = isDark ? '#8F8F9A' : '#64748B';
  const accent = isDark ? '#FF9D43' : '#084887';
  const pillBg = isDark ? '#000000' : '#EDF3FA';
  const pillBorder = isDark ? 'rgba(245, 138, 7, 0.4)' : '#CFE0F2';
  const pillTint = isDark ? '#F9AB55' : '#084887';
  const green = isDark ? '#6BDFB9' : '#059669';
  const greenBg = isDark ? 'rgba(107,223,185,0.12)' : '#ECFDF5';
  const rose = isDark ? '#FB7185' : '#E11D48';
  const roseBg = isDark ? 'rgba(251,113,133,0.13)' : '#FFF1F2';

  const datePillText = isSameLocalDay(occurredAt, new Date())
    ? 'Today'
    : occurredAt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

  const sheetTitle =
    editingExpense && !isDuplicate
      ? 'Edit Split'
      : isDuplicate
        ? 'Duplicate Split'
        : 'Split Expense';

  const sheetSubtitle =
    contextMode === 'GROUP'
      ? activeGroup
        ? `${activeGroup.name} · ${activeGroup.members.length} members`
        : 'Choose a group to split with'
      : directPair
        ? `Direct with ${directPair.friend.displayName}`
        : 'Split 1-on-1 with a friend';

  const perPersonEqualMinor =
    splitMethod === SplitMethod.EQUAL && participants.length > 0 && totalBig > 0n
      ? (totalBig / BigInt(participants.length)).toString()
      : null;

  const autoFillLabel =
    splitMethod === SplitMethod.EXACT
      ? 'Fill evenly'
      : splitMethod === SplitMethod.PERCENTAGE
        ? 'Split 100%'
        : splitMethod === SplitMethod.SHARES
          ? 'Reset 1 each'
          : splitMethod === SplitMethod.ADJUSTMENT
            ? 'Clear'
            : null;

  const showMemberSkeleton =
    contextTransition.transitioning ||
    (contextMode === 'GROUP' && Boolean(selectedGroupId) && groupDetailLoading && !activeGroup);

  const impactLabel = (() => {
    if (myNetImpact === null) return null;
    if (oneWay && totalBig > 0n) {
      const full = formatPaise(effectiveTotalMinor, { currencySymbol: sym });
      if (!oneWay.iPaid) return { text: `${oneWay.friendShort} paid for you · you owe ${full}`, color: rose, bg: roseBg };
      return entryKind === 'MONEY_GIVEN'
        ? { text: `You lent ${oneWay.friendShort} ${full}`, color: green, bg: greenBg }
        : { text: `Paid to ${oneWay.friendShort} · nothing owed back`, color: textMuted, bg: isDark ? 'rgba(255,255,255,0.06)' : '#F1F5FA' };
    }
    if (myNetImpact === 0n) {
      return { text: 'Balanced · ₹0 net', color: textMuted, bg: isDark ? 'rgba(255,255,255,0.06)' : '#F1F5FA' };
    }
    const amt = formatPaise((myNetImpact < 0n ? -myNetImpact : myNetImpact).toString(), {
      currencySymbol: sym,
    });
    if (myNetImpact > 0n) {
      return {
        text: directPair ? `${directPair.friendShort} owes you ${amt}` : `You'll get back ${amt}`,
        color: green,
        bg: greenBg,
      };
    }
    return {
      text: directPair ? `You owe ${directPair.friendShort} ${amt}` : `You owe ${amt}`,
      color: rose,
      bg: roseBg,
    };
  })();

  const selectedGrpSummary =
    (groupsData?.groups ?? []).find((g) => g.id === selectedGroupId) ?? groupsData?.groups?.[0];
  const friendsList = connectionsData?.items ?? [];
  const selectedFriend = friendsList.find((f) => f.userId === selectedFriendId);

  return (
    <AccountPageSheetModal
      visible={visible}
      onClose={onClose}
      topLabel={contextMode === 'GROUP' ? 'GROUP SPLIT' : 'DIRECT SPLIT'}
      title={sheetTitle}
      subtitle={sheetSubtitle}
      closeButtonTestID="split-close-btn"
      testID="split-expense-sheet"
    >
      <View style={{ flex: 1 }}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 6, paddingBottom: 24, gap: 14 }}
          keyboardShouldPersistTaps="handled"
        >
          {/* 1. Group vs Direct Segmented Pill Switcher */}
          {!editingExpense && !defaultGroup && !defaultDirectFriend ? (
            <View
              style={{
                flexDirection: 'row',
                padding: 4,
                borderRadius: 999,
                backgroundColor: cardBg,
                borderWidth: 1,
                borderColor: cardBorder,
                gap: 4,
              }}
            >
              {(
                [
                  { mode: 'GROUP', label: 'Group', icon: 'Users' },
                  { mode: 'DIRECT', label: 'Direct with Friend', icon: 'User' },
                ] as const
              ).map((opt) => {
                const active = contextMode === opt.mode;
                return (
                  <TouchableOpacity
                    key={opt.mode}
                    testID={`split-mode-${opt.mode}`}
                    delayPressIn={0}
                    activeOpacity={0.82}
                    onPress={() => {
                      if (opt.mode === contextMode) return;
                      contextTransition.trigger(() => {
                        setContextMode(opt.mode);
                        setGroupDropdownOpen(false);
                        setFriendDropdownOpen(false);
                        setPaidByDropdownOpen(false);
                        setSplitBetweenDropdownOpen(false);
                        setMultiplePayers(false);
                        if (opt.mode === 'GROUP' && selectedGrpSummary) {
                          setCurrency(selectedGrpSummary.currency || 'INR');
                        } else if (opt.mode === 'DIRECT') {
                          setCurrency('INR');
                        }
                      });
                    }}
                    style={{
                      flex: 1,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      paddingVertical: 9,
                      borderRadius: 999,
                      backgroundColor: active ? pillBg : 'transparent',
                      borderWidth: 1,
                      borderColor: active ? pillBorder : 'transparent',
                    }}
                  >
                    <AppIcon
                      name={opt.icon}
                      size={15}
                      color={active ? pillTint : textMuted}
                      strokeWidth={2.2}
                    />
                    <Text
                      style={{
                        fontSize: 13,
                        fontWeight: '700',
                        color: active ? pillTint : textMuted,
                      }}
                    >
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : null}

          {/* 2. Compact Target Selector (Group or Friend) */}
          {contextMode === 'GROUP' && !editingExpense && (groupsData?.groups?.length ?? 0) > 0 ? (
            <View style={{ gap: 8 }}>
              <TouchableOpacity
                testID="split-group-selector"
                delayPressIn={0}
                activeOpacity={0.82}
                onPress={() => setGroupDropdownOpen((v) => !v)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingHorizontal: 14,
                  paddingVertical: 11,
                  borderRadius: 18,
                  backgroundColor: cardBg,
                  borderWidth: 1,
                  borderColor: groupDropdownOpen ? accent : cardBorder,
                  gap: 10,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
                  {selectedGrpSummary ? (
                    selectedGrpSummary.imageUrl ? (
                      <Avatar
                        name={selectedGrpSummary.name}
                        avatarUrl={selectedGrpSummary.imageUrl}
                        size={32}
                      />
                    ) : (
                      <View
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: 11,
                          backgroundColor: isDark ? 'rgba(255,157,67,0.14)' : 'rgba(8,72,135,0.09)',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <AppIcon
                          name={GROUP_CATEGORY_META[selectedGrpSummary.category]?.icon ?? 'Users'}
                          size={16}
                          color={accent}
                        />
                      </View>
                    )
                  ) : null}
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ fontSize: 10.5, fontWeight: '700', color: textMuted, letterSpacing: 0.6 }}>
                      GROUP
                    </Text>
                    <Text
                      style={{ fontSize: 14.5, fontWeight: '700', color: textPrimary }}
                      numberOfLines={1}
                    >
                      {selectedGrpSummary ? selectedGrpSummary.name : 'Select a group'}
                    </Text>
                  </View>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  {selectedGrpSummary ? (
                    <Text style={{ fontSize: 11.5, color: textMuted, fontWeight: '600' }}>
                      {selectedGrpSummary.memberCount} members
                    </Text>
                  ) : null}
                  <AppIcon
                    name={groupDropdownOpen ? 'ChevronUp' : 'ChevronDown'}
                    size={16}
                    color={textMuted}
                  />
                </View>
              </TouchableOpacity>

              {groupDropdownOpen ? (
                <View
                  style={{
                    borderRadius: 18,
                    borderWidth: 1,
                    borderColor: cardBorder,
                    backgroundColor: cardBg,
                    overflow: 'hidden',
                  }}
                >
                  {(groupsData?.groups ?? []).map((grp, idx) => {
                    const active = selectedGroupId === grp.id;
                    return (
                      <TouchableOpacity
                        key={grp.id}
                        delayPressIn={0}
                        onPress={() => {
                          setGroupDropdownOpen(false);
                          if (selectedGroupId === grp.id) return;
                          contextTransition.trigger(() => {
                            setSelectedGroupId(grp.id);
                            setCurrency(grp.currency || 'INR');
                            setMultiplePayers(false);
                          });
                        }}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          paddingHorizontal: 14,
                          paddingVertical: 11,
                          borderTopWidth: idx === 0 ? 0 : StyleSheet.hairlineWidth,
                          borderTopColor: hairline,
                          backgroundColor: active
                            ? isDark
                              ? 'rgba(255,157,67,0.10)'
                              : '#F0F5FC'
                            : 'transparent',
                        }}
                      >
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                          <Avatar name={grp.name} avatarUrl={grp.imageUrl} size={28} />
                          <View style={{ flex: 1 }}>
                            <Text
                              style={{
                                fontSize: 14,
                                fontWeight: active ? '700' : '600',
                                color: textPrimary,
                              }}
                              numberOfLines={1}
                            >
                              {grp.name}
                            </Text>
                            <Text style={{ fontSize: 11, color: textMuted }}>
                              {grp.memberCount} members · {grp.currency}
                            </Text>
                          </View>
                        </View>
                        {active ? <AppIcon name="Check" size={16} color={pillTint} /> : null}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ) : null}
            </View>
          ) : null}

          {contextMode === 'DIRECT' && !defaultDirectFriend && !editingExpense ? (
            <View style={{ gap: 8 }}>
              <TouchableOpacity
                testID="split-friend-selector"
                delayPressIn={0}
                activeOpacity={0.82}
                onPress={() => setFriendDropdownOpen((v) => !v)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingHorizontal: 14,
                  paddingVertical: 11,
                  borderRadius: 18,
                  backgroundColor: cardBg,
                  borderWidth: 1,
                  borderColor: friendDropdownOpen ? accent : cardBorder,
                  gap: 10,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
                  {selectedFriend ? (
                    <Avatar
                      name={selectedFriend.displayName}
                      avatarUrl={selectedFriend.avatarUrl}
                      size={32}
                    />
                  ) : (
                    <View
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 16,
                        backgroundColor: isDark ? 'rgba(255,157,67,0.14)' : 'rgba(8,72,135,0.09)',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <AppIcon name="User" size={16} color={accent} />
                    </View>
                  )}
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ fontSize: 10.5, fontWeight: '700', color: textMuted, letterSpacing: 0.6 }}>
                      SPLIT WITH
                    </Text>
                    <Text
                      style={{
                        fontSize: 14.5,
                        fontWeight: '700',
                        color: selectedFriend ? textPrimary : textMuted,
                      }}
                      numberOfLines={1}
                    >
                      {selectedFriend ? selectedFriend.displayName : 'Choose a friend'}
                    </Text>
                  </View>
                </View>
                <AppIcon
                  name={friendDropdownOpen ? 'ChevronUp' : 'ChevronDown'}
                  size={16}
                  color={textMuted}
                />
              </TouchableOpacity>

              {friendDropdownOpen ? (
                <View
                  style={{
                    borderRadius: 18,
                    borderWidth: 1,
                    borderColor: cardBorder,
                    backgroundColor: cardBg,
                    overflow: 'hidden',
                  }}
                >
                  {friendsList.length === 0 ? (
                    <Text style={{ padding: 14, fontSize: 13, color: textMuted, textAlign: 'center' }}>
                      No connected friends yet. Add friends first to start a direct split.
                    </Text>
                  ) : (
                    friendsList.map((conn, idx) => {
                      const active = selectedFriendId === conn.userId;
                      return (
                        <TouchableOpacity
                          key={conn.userId}
                          delayPressIn={0}
                          onPress={() => {
                            setFriendDropdownOpen(false);
                            if (selectedFriendId === conn.userId) return;
                            contextTransition.trigger(() => {
                              setSelectedFriendId(conn.userId);
                              setMultiplePayers(false);
                            });
                          }}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            paddingHorizontal: 14,
                            paddingVertical: 11,
                            borderTopWidth: idx === 0 ? 0 : StyleSheet.hairlineWidth,
                            borderTopColor: hairline,
                            backgroundColor: active
                              ? isDark
                                ? 'rgba(255,157,67,0.10)'
                                : '#F0F5FC'
                              : 'transparent',
                          }}
                        >
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                            <Avatar name={conn.displayName} avatarUrl={conn.avatarUrl} size={28} />
                            <View style={{ flex: 1 }}>
                              <Text
                                style={{
                                  fontSize: 14,
                                  fontWeight: active ? '700' : '600',
                                  color: textPrimary,
                                }}
                                numberOfLines={1}
                              >
                                {conn.displayName}
                              </Text>
                              {conn.username ? (
                                <Text style={{ fontSize: 11, color: textMuted }}>
                                  @{conn.username}
                                </Text>
                              ) : null}
                            </View>
                          </View>
                          {active ? <AppIcon name="Check" size={16} color={pillTint} /> : null}
                        </TouchableOpacity>
                      );
                    })
                  )}
                </View>
              ) : null}
            </View>
          ) : null}

          {/* 3. Amount & Description Hero Card */}
          <View
            style={{
              borderRadius: 24,
              paddingHorizontal: 18,
              paddingVertical: 18,
              backgroundColor: heroBg,
              borderWidth: 1,
              borderColor: amountFocused ? pillBorder : heroBorder,
              gap: 12,
            }}
          >
            <View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, { borderRadius: 23, overflow: 'hidden' }]}
            >
              <Svg
                style={StyleSheet.absoluteFill}
                width="100%"
                height="100%"
                preserveAspectRatio="none"
                viewBox="0 0 100 100"
              >
                <Defs>
                  <LinearGradient id="splitHeroGrad" x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0" stopColor={isDark ? '#1D1918' : '#FFFFFF'} stopOpacity="1" />
                    <Stop offset="1" stopColor={isDark ? '#141416' : '#F7FAFE'} stopOpacity="1" />
                  </LinearGradient>
                  <RadialGradient
                    id="splitHeroGlow"
                    cx="98"
                    cy="0"
                    r="82"
                    fx="98"
                    fy="0"
                    gradientUnits="userSpaceOnUse"
                  >
                    <Stop
                      offset="0"
                      stopColor={isDark ? '#FB7185' : '#FFE4E6'}
                      stopOpacity={isDark ? '0.24' : '0.72'}
                    />
                    <Stop offset="1" stopColor={isDark ? '#1D1918' : '#FFFFFF'} stopOpacity="0" />
                  </RadialGradient>
                </Defs>
                <Rect x="0" y="0" width="100" height="100" fill="url(#splitHeroGrad)" />
                <Rect x="0" y="0" width="100" height="100" fill="url(#splitHeroGlow)" />
              </Svg>
            </View>

            {/* Top Row: AMOUNT label + Calendar date pill (mirrors + Transaction) */}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: '800',
                  letterSpacing: 0.9,
                  color: textMuted,
                }}
              >
                {splitMethod === SplitMethod.ITEMIZED ? 'ITEMIZED TOTAL' : `AMOUNT · ${currency}`}
              </Text>
              <TouchableOpacity
                delayPressIn={0}
                activeOpacity={0.8}
                onPress={() => setCalendarOpen(true)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                  paddingHorizontal: 11,
                  paddingVertical: 5,
                  borderRadius: 999,
                  backgroundColor: isDark ? 'rgba(255,255,255,0.07)' : '#F1F5FA',
                  borderWidth: 1,
                  borderColor: cardBorder,
                }}
              >
                <AppIcon name="Calendar" size={12.5} color={pillTint} />
                <Text style={{ fontSize: 12, fontWeight: '600', color: textPrimary }}>
                  {datePillText}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Centered Amount Input */}
            {splitMethod !== SplitMethod.ITEMIZED ? (
              <View style={{ alignItems: 'center', gap: 6, paddingVertical: 2 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
                  <Text
                    style={{
                      fontSize: 32,
                      fontWeight: '700',
                      color: totalBig > 0n ? textPrimary : textMuted,
                      marginRight: 4,
                    }}
                  >
                    {sym}
                  </Text>
                  <View style={{ position: 'relative', justifyContent: 'center', minWidth: 116, maxWidth: 260 }}>
                    {!amountInput ? (
                      <Text
                        pointerEvents="none"
                        style={{
                          position: 'absolute',
                          left: 0,
                          fontSize: 44,
                          fontWeight: '800',
                          letterSpacing: -1.4,
                          includeFontPadding: false,
                          fontVariant: ['tabular-nums'],
                          color: isDark ? 'rgba(255,255,255,0.22)' : '#CBD5E1',
                        }}
                      >
                        0.00
                      </Text>
                    ) : null}
                    <TextInput
                      testID="split-amount-input"
                      value={amountInput}
                      onChangeText={setAmountInput}
                      onFocus={() => setAmountFocused(true)}
                      onBlur={() => setAmountFocused(false)}
                      keyboardType="decimal-pad"
                      style={{
                        fontSize: 44,
                        fontWeight: '800',
                        color: textPrimary,
                        minWidth: 116,
                        maxWidth: 260,
                        textAlign: 'left',
                        letterSpacing: -1.4,
                        paddingVertical: 0,
                        paddingHorizontal: 0,
                        includeFontPadding: false,
                        fontVariant: ['tabular-nums'],
                      }}
                    />
                  </View>
                </View>

                {perPersonEqualMinor && !oneWay ? (
                  <View
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 4,
                      borderRadius: 999,
                      backgroundColor: isDark ? 'rgba(255,157,67,0.14)' : 'rgba(8,72,135,0.08)',
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 11.5,
                        fontWeight: '700',
                        color: pillTint,
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      {formatPaise(perPersonEqualMinor, { currencySymbol: sym })} each ·{' '}
                      {participants.length} {participants.length === 1 ? 'person' : 'people'}
                    </Text>
                  </View>
                ) : null}
              </View>
            ) : (
              <View style={{ alignItems: 'center', gap: 2, paddingVertical: 4 }}>
                <Text style={{ fontSize: 38, fontWeight: '800', color: pillTint, fontVariant: ['tabular-nums'] }}>
                  {formatPaise(effectiveTotalMinor, { currencySymbol: sym })}
                </Text>
              </View>
            )}

            {/* Description Input + inline Note toggle (mirrors + Transaction payee row) */}
            <View
              style={{
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: hairline,
                paddingTop: 10,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <View style={{ flex: 1, position: 'relative', justifyContent: 'center' }}>
                {!title ? (
                  <Text
                    pointerEvents="none"
                    numberOfLines={1}
                    style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      textAlign: 'center',
                      fontSize: 16,
                      fontWeight: '600',
                      color: isDark ? 'rgba(255,255,255,0.38)' : '#94A3B8',
                    }}
                  >
                    {contextMode === 'DIRECT'
                      ? 'What did you split? (Coffee, cab...)'
                      : 'What was this expense for?'}
                  </Text>
                ) : null}
                <TextInput
                  testID="split-title-input"
                  value={title}
                  onChangeText={setTitle}
                  placeholder=""
                  style={{
                    minHeight: 40,
                    fontSize: 16,
                    fontWeight: '600',
                    color: textPrimary,
                    paddingVertical: 4,
                    textAlign: 'center',
                  }}
                />
              </View>
            </View>

          </View>

          {/* 4. Category, Paid From & Payment Method (mirrors Record Expense) */}
          <View
            style={{
              borderRadius: 20,
              padding: 14,
              backgroundColor: cardBg,
              borderWidth: 1,
              borderColor: cardBorder,
              gap: 10,
            }}
          >
            <Text style={{ fontSize: 12.5, fontWeight: '700', color: textMuted }}>Category</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
              {EXPENSE_CATEGORIES.map((cat) => {
                const active = category === cat.name;
                return (
                  <TouchableOpacity
                    key={cat.name}
                    delayPressIn={0}
                    activeOpacity={0.8}
                    onPress={() => setCategory(cat.name)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      alignSelf: 'flex-start',
                      gap: 6,
                      paddingHorizontal: 11,
                      paddingVertical: 7,
                      borderRadius: 999,
                      backgroundColor: active
                        ? pillBg
                        : isDark
                        ? '#1E1E22'
                        : '#F4F6FA',
                      borderWidth: 1,
                      borderColor: active
                        ? pillBorder
                        : isDark
                        ? 'rgba(255,255,255,0.16)'
                        : '#E2E8F0',
                    }}
                  >
                    <AppIcon
                      name={cat.icon}
                      size={13}
                      color={active ? pillTint : textMuted}
                    />
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: active ? '700' : '600',
                        color: active
                          ? pillTint
                          : isDark
                          ? '#E4E4E7'
                          : '#334155',
                      }}
                    >
                      {cat.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* 4b. Paid From & Payment Method (separate card) */}
          <View
            style={{
              borderRadius: 20,
              padding: 14,
              backgroundColor: cardBg,
              borderWidth: 1,
              borderColor: cardBorder,
              gap: 10,
            }}
          >
            {ledgerAccounts.length > 0 ? (
              <>
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: textMuted }}>
                  Paid From
                </Text>
                <MyPaymentAccountChips
                  accounts={ledgerAccounts}
                  selectedAccountId={myPaymentAccountId}
                  onSelect={(account) => {
                    setMyPaymentAccountId(account.id);
                    setMyPaymentMethod(
                      account.paymentMethods?.default ||
                        (account.type === AccountType.CASH
                          ? 'CASH'
                          : account.type === AccountType.WALLET
                          ? 'WALLET'
                          : 'UPI'),
                    );
                  }}
                />
              </>
            ) : null}

            {/* Payment Method */}
            {(() => {
              const selectedAcc = ledgerAccounts.find((a) => a.id === myPaymentAccountId);
              if (selectedAcc?.type === AccountType.CASH) return null;
              const allowed =
                selectedAcc?.paymentMethods?.allowed ??
                (selectedAcc?.type === AccountType.WALLET
                  ? ['WALLET', 'UPI']
                  : selectedAcc?.type === AccountType.CREDIT_CARD
                  ? ['CREDIT_CARD', 'UPI', 'OTHER']
                  : ['UPI', 'DEBIT_CARD', 'BANK_TRANSFER', 'OTHER']);
              if (allowed.length <= 1) return null;
              const formatLabel = (m: string) =>
                m
                  .toLowerCase()
                  .split('_')
                  .map((w) => (w === 'upi' ? 'UPI' : w.charAt(0).toUpperCase() + w.slice(1)))
                  .join(' ');
              return (
                <>
                  {ledgerAccounts.length > 0 ? (
                    <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: hairline, marginVertical: 4 }} />
                  ) : null}
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: textMuted }}>
                    Payment Method
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
                    {allowed.map((method: string) => {
                      const active = myPaymentMethod === method;
                      return (
                        <TouchableOpacity
                          key={method}
                          delayPressIn={0}
                          activeOpacity={0.8}
                          onPress={() => setMyPaymentMethod(method)}
                          style={{
                            alignSelf: 'flex-start',
                            paddingHorizontal: 11,
                            paddingVertical: 7,
                            borderRadius: 999,
                            backgroundColor: active
                              ? pillBg
                              : isDark
                              ? '#1E1E22'
                              : '#F4F6FA',
                            borderWidth: 1,
                            borderColor: active
                              ? pillBorder
                              : isDark
                              ? 'rgba(255,255,255,0.16)'
                              : '#E2E8F0',
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: active ? '700' : '600',
                              color: active
                                ? pillTint
                                : isDark
                                ? '#E4E4E7'
                                : '#334155',
                            }}
                          >
                            {formatLabel(method)}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </>
              );
            })()}
          </View>

          {showMemberSkeleton ? (
            <View
              testID="split-members-skeleton"
              style={{
                backgroundColor: cardBg,
                borderRadius: 22,
                borderWidth: 1,
                borderColor: cardBorder,
                padding: 16,
                gap: 12,
              }}
            >
              <SkeletonBox width="45%" height={12} borderRadius={5} />
              <SkeletonBox width="100%" height={40} borderRadius={12} />
              <SkeletonBox width="100%" height={40} borderRadius={12} />
            </View>
          ) : (
            <>

              {/* 6. Grouped Paid By + Split Between Card */}
              {allPoolMembers.length > 0 ? (
                <View
                  style={{
                    backgroundColor: cardBg,
                    borderRadius: 22,
                    borderWidth: 1,
                    borderColor: cardBorder,
                    overflow: 'hidden',
                  }}
                >
                  {/* Paid By Row */}
                  {(() => {
                    const selectedPayer = allPoolMembers.find(
                      (m) => m.memberId === singlePayerMemberId,
                    );
                    const paidByLabel = multiplePayers
                      ? 'Multiple people'
                      : selectedPayer?.displayName ?? 'Select payer';
                    return (
                      <View>
                        <TouchableOpacity
                          delayPressIn={0}
                          activeOpacity={0.8}
                          onPress={() => {
                            setPaidByDropdownOpen((v) => !v);
                            setSplitBetweenDropdownOpen(false);
                          }}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            paddingHorizontal: 16,
                            paddingVertical: 13,
                            gap: 10,
                          }}
                        >
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                            {!multiplePayers && selectedPayer ? (
                              <Avatar
                                name={selectedPayer.displayName}
                                avatarUrl={avatarByMemberId.get(selectedPayer.memberId)}
                                size={32}
                              />
                            ) : (
                              <View
                                style={{
                                  width: 32,
                                  height: 32,
                                  borderRadius: 16,
                                  backgroundColor: isDark
                                    ? 'rgba(255,157,67,0.14)'
                                    : 'rgba(8,72,135,0.09)',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                <AppIcon name="Users" size={16} color={accent} />
                              </View>
                            )}
                            <View style={{ flex: 1 }}>
                              <Text style={{ fontSize: 11, fontWeight: '600', color: textMuted }}>
                                Paid by
                              </Text>
                              <Text
                                style={{ fontSize: 14.5, fontWeight: '700', color: textPrimary }}
                                numberOfLines={1}
                              >
                                {paidByLabel}
                              </Text>
                            </View>
                          </View>
                          <AppIcon
                            name={paidByDropdownOpen ? 'ChevronUp' : 'ChevronDown'}
                            size={16}
                            color={textMuted}
                          />
                        </TouchableOpacity>

                        {paidByDropdownOpen ? (
                          <View
                            style={{
                              borderTopWidth: StyleSheet.hairlineWidth,
                              borderTopColor: hairline,
                              backgroundColor: isDark ? '#0E0E11' : '#F8FAFD',
                            }}
                          >
                            {allPoolMembers.map((m, idx) => {
                              const active = !multiplePayers && singlePayerMemberId === m.memberId;
                              return (
                                <TouchableOpacity
                                  key={m.memberId}
                                  delayPressIn={0}
                                  onPress={() => {
                                    setMultiplePayers(false);
                                    setSinglePayerMemberId(m.memberId);
                                    setPaidByDropdownOpen(false);
                                  }}
                                  style={{
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    paddingHorizontal: 16,
                                    paddingVertical: 10,
                                    borderTopWidth: idx === 0 ? 0 : StyleSheet.hairlineWidth,
                                    borderTopColor: hairline,
                                  }}
                                >
                                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                                    <Avatar
                                      name={m.displayName}
                                      avatarUrl={avatarByMemberId.get(m.memberId)}
                                      size={26}
                                    />
                                    <Text
                                      style={{
                                        fontSize: 14,
                                        fontWeight: active ? '700' : '500',
                                        color: active ? pillTint : textPrimary,
                                      }}
                                      numberOfLines={1}
                                    >
                                      {m.displayName}
                                    </Text>
                                  </View>
                                  {active ? <AppIcon name="Check" size={16} color={pillTint} /> : null}
                                </TouchableOpacity>
                              );
                            })}
                            <TouchableOpacity
                              delayPressIn={0}
                              onPress={() => {
                                setMultiplePayers(true);
                                setPaidByDropdownOpen(false);
                              }}
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                paddingHorizontal: 16,
                                paddingVertical: 10,
                                borderTopWidth: StyleSheet.hairlineWidth,
                                borderTopColor: hairline,
                              }}
                            >
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                                <AppIcon name="Users" size={16} color={pillTint} />
                                <Text style={{ fontSize: 14, fontWeight: '700', color: pillTint }}>
                                  Multiple people
                                </Text>
                              </View>
                              {multiplePayers ? (
                                <AppIcon name="Check" size={16} color={pillTint} />
                              ) : null}
                            </TouchableOpacity>
                          </View>
                        ) : null}

                        {multiplePayers ? (
                          <View
                            style={{
                              paddingHorizontal: 16,
                              paddingBottom: 12,
                              gap: 8,
                              borderTopWidth: StyleSheet.hairlineWidth,
                              borderTopColor: hairline,
                              paddingTop: 10,
                            }}
                          >
                            {allPoolMembers.map((m) => (
                              <View
                                key={m.memberId}
                                style={{
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 10,
                                }}
                              >
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                                  <Avatar
                                    name={m.displayName}
                                    avatarUrl={avatarByMemberId.get(m.memberId)}
                                    size={24}
                                  />
                                  <Text style={{ fontSize: 13.5, color: textPrimary, flex: 1 }} numberOfLines={1}>
                                    {m.displayName}
                                  </Text>
                                </View>
                                <TextInput
                                  value={payerAmountsInput[m.memberId] ?? ''}
                                  onChangeText={(txt) =>
                                    setPayerAmountsInput((prev) => ({ ...prev, [m.memberId]: txt }))
                                  }
                                  placeholder="0.00"
                                  placeholderTextColor={textMuted}
                                  keyboardType="decimal-pad"
                                  style={{
                                    width: 106,
                                    paddingHorizontal: 11,
                                    paddingVertical: 7,
                                    borderRadius: 12,
                                    backgroundColor: isDark ? '#0D0D10' : '#F8FAFC',
                                    borderWidth: 1,
                                    borderColor: cardBorder,
                                    color: textPrimary,
                                    fontSize: 14,
                                    fontWeight: '700',
                                    textAlign: 'right',
                                    fontVariant: ['tabular-nums'],
                                  }}
                                />
                              </View>
                            ))}
                            {!payersValidation.isValid ? (
                              <Text style={{ fontSize: 12, color: rose, fontWeight: '600' }}>
                                Remaining to allocate:{' '}
                                {formatPaise(payersValidation.remainingMinor, { currencySymbol: sym })}
                              </Text>
                            ) : null}
                          </View>
                        ) : null}
                      </View>
                    );
                  })()}

                  {/* Split Between Row (hairline divided inside the same card) */}
                  <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: hairline }}>
                    <TouchableOpacity
                      testID="split-between-toggle"
                      delayPressIn={0}
                      activeOpacity={0.8}
                      onPress={() => {
                        setSplitBetweenDropdownOpen((v) => !v);
                        setPaidByDropdownOpen(false);
                      }}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        paddingHorizontal: 16,
                        paddingVertical: 13,
                        gap: 10,
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                        <View style={{ flexDirection: 'row' }}>
                          {participants.slice(0, 3).map((p, idx) => (
                            <View
                              key={p.memberId}
                              style={{
                                marginLeft: idx === 0 ? 0 : -8,
                                borderRadius: 14,
                                borderWidth: 1.5,
                                borderColor: cardBg,
                              }}
                            >
                              <Avatar
                                name={p.displayName}
                                avatarUrl={avatarByMemberId.get(p.memberId)}
                                size={26}
                              />
                            </View>
                          ))}
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: 11, fontWeight: '600', color: textMuted }}>
                            Split between ({participants.length}/{allPoolMembers.length})
                          </Text>
                          <Text
                            style={{ fontSize: 14.5, fontWeight: '700', color: textPrimary }}
                            numberOfLines={1}
                          >
                            {participants.length === 0
                              ? 'Select participants'
                              : participants.length === allPoolMembers.length
                                ? `All ${allPoolMembers.length} people`
                                : participants.map((p) => firstName(p.displayName)).join(', ')}
                          </Text>
                        </View>
                      </View>
                      <AppIcon
                        name={splitBetweenDropdownOpen ? 'ChevronUp' : 'ChevronDown'}
                        size={16}
                        color={textMuted}
                      />
                    </TouchableOpacity>

                    {splitBetweenDropdownOpen ? (
                      <View
                        style={{
                          borderTopWidth: StyleSheet.hairlineWidth,
                          borderTopColor: hairline,
                          backgroundColor: isDark ? '#0E0E11' : '#F8FAFD',
                        }}
                      >
                        <View
                          style={{
                            flexDirection: 'row',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            paddingHorizontal: 16,
                            paddingVertical: 8,
                            borderBottomWidth: StyleSheet.hairlineWidth,
                            borderBottomColor: hairline,
                          }}
                        >
                          <Text style={{ fontSize: 11.5, fontWeight: '700', color: textMuted }}>
                            {participants.length} selected
                          </Text>
                          <View style={{ flexDirection: 'row', gap: 14 }}>
                            <TouchableOpacity
                              delayPressIn={0}
                              onPress={() =>
                                setIncludedMemberIds(allPoolMembers.map((m) => m.memberId))
                              }
                            >
                              <Text style={{ fontSize: 12, fontWeight: '700', color: pillTint }}>
                                Select all
                              </Text>
                            </TouchableOpacity>
                            {participants.length > 0 ? (
                              <TouchableOpacity
                                delayPressIn={0}
                                onPress={() => setIncludedMemberIds([])}
                              >
                                <Text style={{ fontSize: 12, fontWeight: '600', color: textMuted }}>
                                  Clear
                                </Text>
                              </TouchableOpacity>
                            ) : null}
                          </View>
                        </View>
                        {allPoolMembers.map((m, idx) => {
                          const selected = includedMemberIds.includes(m.memberId);
                          return (
                            <TouchableOpacity
                              key={m.memberId}
                              testID={`split-participant-${m.memberId}`}
                              delayPressIn={0}
                              onPress={() => toggleParticipant(m.memberId)}
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                paddingHorizontal: 16,
                                paddingVertical: 10,
                                borderTopWidth: idx === 0 ? 0 : StyleSheet.hairlineWidth,
                                borderTopColor: hairline,
                              }}
                            >
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                                <Avatar
                                  name={m.displayName}
                                  avatarUrl={avatarByMemberId.get(m.memberId)}
                                  size={26}
                                />
                                <Text
                                  style={{
                                    fontSize: 14,
                                    fontWeight: selected ? '700' : '500',
                                    color: selected ? textPrimary : textMuted,
                                  }}
                                  numberOfLines={1}
                                >
                                  {m.displayName}
                                </Text>
                              </View>
                              <View
                                style={{
                                  width: 22,
                                  height: 22,
                                  borderRadius: 7,
                                  borderWidth: 1.5,
                                  borderColor: selected ? pillTint : cardBorder,
                                  backgroundColor: selected ? pillTint : 'transparent',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                {selected ? (
                                  <AppIcon
                                    name="Check"
                                    size={13}
                                    color={isDark ? '#160D00' : '#FFFFFF'}
                                    strokeWidth={2.6}
                                  />
                                ) : null}
                              </View>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    ) : null}
                  </View>
                </View>
              ) : null}

              {/* 7. Split Method & Live Preview Card (or, when only they owe, a loan) */}
              {oneWay ? (
                <View
                  testID="split-one-way"
                  style={{
                    backgroundColor: cardBg,
                    borderRadius: 22,
                    borderWidth: 1,
                    borderColor: oneWay.iPaid ? (isDark ? 'rgba(74,222,128,0.35)' : '#BBF7D0') : (isDark ? 'rgba(251,113,133,0.35)' : '#FECDD3'),
                    padding: 16,
                    gap: 12,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <View
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: 12,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: oneWay.iPaid ? greenBg : roseBg,
                      }}
                    >
                      <AppIcon name={oneWay.iPaid ? 'ArrowUpRight' : 'ArrowDownLeft'} size={18} color={oneWay.iPaid ? green : rose} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 15, fontWeight: '800', color: textPrimary }}>
                        {oneWay.iPaid
                          ? entryKind === 'MONEY_GIVEN'
                            ? `You lent ${oneWay.friendShort} money`
                            : `You paid ${oneWay.friendShort}`
                          : `${oneWay.friendShort} paid for you`}
                      </Text>
                      <Text style={{ fontSize: 12.5, color: textMuted, marginTop: 2 }}>
                        {oneWay.iPaid
                          ? entryKind === 'MONEY_GIVEN'
                            ? `Not a split. ${oneWay.friendShort} pays you back the full amount.`
                            : `Just your expense. ${oneWay.friendShort} doesn't owe you anything.`
                          : `Not a split. You owe ${oneWay.friendShort} the full amount.`}
                      </Text>
                    </View>
                  </View>
                  {oneWay.iPaid ? (
                    <View style={{ flexDirection: 'row', padding: 4, borderRadius: 999, backgroundColor: isDark ? '#0D0D10' : '#F1F5FA', gap: 4 }}>
                      {(
                        [
                          { kind: 'LENT', label: 'Lent money' },
                          { kind: 'PAYMENT', label: `Paid to ${oneWay.friendShort}` },
                        ] as const
                      ).map((opt) => {
                        const active = oneWayKind === opt.kind;
                        return (
                          <TouchableOpacity
                            key={opt.kind}
                            testID={`split-one-way-${opt.kind}`}
                            delayPressIn={0}
                            activeOpacity={0.82}
                            onPress={() => setOneWayKind(opt.kind)}
                            accessibilityRole="button"
                            accessibilityState={{ selected: active }}
                            style={{
                              flex: 1,
                              paddingVertical: 9,
                              borderRadius: 999,
                              alignItems: 'center',
                              backgroundColor: active ? pillBg : 'transparent',
                              borderWidth: 1,
                              borderColor: active ? pillBorder : 'transparent',
                            }}
                          >
                            <Text style={{ fontSize: 13, fontWeight: '700', color: active ? pillTint : textMuted }} numberOfLines={1}>
                              {opt.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  ) : null}
                  <Text style={{ fontSize: 12, color: textMuted, lineHeight: 17 }}>
                    {oneWay.iPaid
                      ? entryKind === 'MONEY_GIVEN'
                        ? `Money you gave ${oneWay.friendShort}, or something you paid for them, that they will return.`
                        : `You paid ${oneWay.friendShort} for something, and that is it. It goes into your expenses with ${oneWay.friendShort} as the payee.`
                      : 'Add yourself to "Split between" if you shared it.'}
                  </Text>
                </View>
              ) : (
              <View
                style={{
                  backgroundColor: cardBg,
                  borderRadius: 22,
                  borderWidth: 1,
                  borderColor: cardBorder,
                  padding: 16,
                  gap: 12,
                }}
              >
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '700',
                      letterSpacing: 0.7,
                      color: textMuted,
                    }}
                  >
                    SPLIT BREAKDOWN
                  </Text>
                  {autoFillLabel && participants.length > 0 ? (
                    <TouchableOpacity delayPressIn={0} onPress={handleAutoFillMethod}>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: pillTint }}>
                        {autoFillLabel}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={{ gap: 7 }}
                >
                  {SPLIT_METHODS.map((method) => {
                    const active = splitMethod === method;
                    return (
                      <TouchableOpacity
                        key={method}
                        testID={`split-method-${method}`}
                        delayPressIn={0}
                        activeOpacity={0.8}
                        onPress={() => {
                          if (method === splitMethod) return;
                          splitTransition.trigger(() => setSplitMethod(method));
                        }}
                        style={{
                          paddingHorizontal: 13,
                          paddingVertical: 7,
                          borderRadius: 999,
                          backgroundColor: active
                            ? pillBg
                            : isDark
                              ? '#1E1E22'
                              : '#F1F5FA',
                          borderWidth: 1,
                          borderColor: active ? pillBorder : 'transparent',
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: '700',
                            color: active ? pillTint : textMuted,
                          }}
                        >
                          {SPLIT_METHOD_LABELS[method] ?? formatSplitMethodLabel(method)}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                {splitTransition.transitioning ? (
                  <View testID="split-breakdown-skeleton" style={{ gap: 10, paddingVertical: 4 }}>
                    {Array.from({ length: Math.min(Math.max(participants.length, 2), 4) }).map(
                      (_, idx) => (
                        <View
                          key={idx}
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
                        >
                          <SkeletonBox width={30} height={30} borderRadius={15} />
                          <SkeletonBox width="44%" height={13} borderRadius={5} style={{ flex: 1 }} />
                          <SkeletonBox width={68} height={15} borderRadius={6} />
                        </View>
                      ),
                    )}
                  </View>
                ) : splitMethod === SplitMethod.ITEMIZED ? (
                  <View style={{ gap: 10 }}>
                    {items.map((item, idx) => (
                      <View
                        key={idx}
                        style={{
                          padding: 10,
                          borderRadius: 14,
                          borderWidth: 1,
                          borderColor: cardBorder,
                          gap: 8,
                        }}
                      >
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <TextInput
                            value={item.name}
                            onChangeText={(txt) =>
                              setItems((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, name: txt } : x)),
                              )
                            }
                            placeholder="Item name"
                            placeholderTextColor={textMuted}
                            style={[s.input, { flex: 1, paddingVertical: 8, borderRadius: 12 }]}
                          />
                          <TextInput
                            value={item.amountText}
                            onChangeText={(txt) =>
                              setItems((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, amountText: txt } : x)),
                              )
                            }
                            placeholder="0.00"
                            placeholderTextColor={textMuted}
                            keyboardType="decimal-pad"
                            style={[
                              s.input,
                              { width: 92, paddingVertical: 8, borderRadius: 12, textAlign: 'right' },
                            ]}
                          />
                          <TouchableOpacity
                            delayPressIn={0}
                            onPress={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                            style={{ justifyContent: 'center', paddingHorizontal: 4 }}
                          >
                            <AppIcon name="Trash2" size={16} color={rose} />
                          </TouchableOpacity>
                        </View>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                          {participants.map((p) => {
                            const assigned = item.assignedMemberIds.includes(p.memberId);
                            return (
                              <TouchableOpacity
                                key={p.memberId}
                                delayPressIn={0}
                                onPress={() =>
                                  setItems((prev) =>
                                    prev.map((x, i) => {
                                      if (i !== idx) return x;
                                      const nextIds = assigned
                                        ? x.assignedMemberIds.filter((id) => id !== p.memberId)
                                        : [...x.assignedMemberIds, p.memberId];
                                      return { ...x, assignedMemberIds: nextIds };
                                    }),
                                  )
                                }
                                style={{
                                  paddingHorizontal: 9,
                                  paddingVertical: 5,
                                  borderRadius: 999,
                                  backgroundColor: assigned ? pillBg : isDark ? '#1E1E22' : '#F1F5FA',
                                  borderWidth: 1,
                                  borderColor: assigned ? pillBorder : 'transparent',
                                }}
                              >
                                <Text
                                  style={{
                                    fontSize: 11,
                                    fontWeight: '600',
                                    color: assigned ? pillTint : textMuted,
                                  }}
                                >
                                  {p.displayName}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      </View>
                    ))}

                    <TouchableOpacity
                      delayPressIn={0}
                      onPress={handleAddItem}
                      style={[s.secondaryBtn, { paddingVertical: 10 }]}
                    >
                      <AppIcon name="Plus" size={15} color={textPrimary} />
                      <Text style={s.secondaryBtnText}>Add Item</Text>
                    </TouchableOpacity>

                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      {[
                        { val: taxInput, set: setTaxInput, label: 'Tax' },
                        { val: tipInput, set: setTipInput, label: 'Tip' },
                        { val: serviceInput, set: setServiceInput, label: 'Service' },
                        { val: discountInput, set: setDiscountInput, label: 'Discount' },
                      ].map((f) => (
                        <TextInput
                          key={f.label}
                          value={f.val}
                          onChangeText={f.set}
                          placeholder={f.label}
                          placeholderTextColor={textMuted}
                          keyboardType="decimal-pad"
                          style={[
                            s.input,
                            { flex: 1, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 12, fontSize: 12.5 },
                          ]}
                        />
                      ))}
                    </View>

                    <TouchableOpacity
                      delayPressIn={0}
                      onPress={() =>
                        setExtraAllocMode((m) =>
                          m === 'PROPORTIONAL' ? 'EQUAL' : 'PROPORTIONAL',
                        )
                      }
                    >
                      <Text style={{ fontSize: 12, color: pillTint, fontWeight: '600' }}>
                        Extra charges allocation: {extraAllocMode} (tap to toggle)
                      </Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View>
                    {participants.map((p, idx) => {
                      const sp = splitResult.splits.find((x) => x.memberId === p.memberId);
                      const owedLabel = formatPaise(sp?.owedAmountMinor ?? '0', {
                        currencySymbol: sym,
                      });
                      return (
                        <View
                          key={p.memberId}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 10,
                            paddingVertical: 9,
                            ...(idx > 0
                              ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: hairline }
                              : {}),
                          }}
                        >
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, flex: 1, minWidth: 0 }}>
                            <Avatar
                              name={p.displayName}
                              avatarUrl={avatarByMemberId.get(p.memberId)}
                              size={28}
                            />
                            <Text
                              style={{ fontSize: 13.5, fontWeight: '600', color: textPrimary, flex: 1 }}
                              numberOfLines={1}
                            >
                              {p.displayName}
                            </Text>
                          </View>

                          {splitMethod === SplitMethod.EXACT ? (
                            <TextInput
                              value={exactInputs[p.memberId] ?? ''}
                              onChangeText={(txt) =>
                                setExactInputs((prev) => ({ ...prev, [p.memberId]: txt }))
                              }
                              placeholder="0.00"
                              placeholderTextColor={textMuted}
                              keyboardType="decimal-pad"
                              style={{
                                width: 96,
                                paddingHorizontal: 10,
                                paddingVertical: 6,
                                borderRadius: 11,
                                backgroundColor: isDark ? '#0D0D10' : '#F8FAFC',
                                borderWidth: 1,
                                borderColor: cardBorder,
                                color: textPrimary,
                                fontSize: 13.5,
                                fontWeight: '700',
                                textAlign: 'right',
                                fontVariant: ['tabular-nums'],
                              }}
                            />
                          ) : splitMethod === SplitMethod.PERCENTAGE ? (
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                              <TextInput
                                value={percentInputs[p.memberId] ?? ''}
                                onChangeText={(txt) =>
                                  setPercentInputs((prev) => ({ ...prev, [p.memberId]: txt }))
                                }
                                placeholder="0"
                                placeholderTextColor={textMuted}
                                keyboardType="decimal-pad"
                                style={{
                                  width: 64,
                                  paddingHorizontal: 8,
                                  paddingVertical: 6,
                                  borderRadius: 11,
                                  backgroundColor: isDark ? '#0D0D10' : '#F8FAFC',
                                  borderWidth: 1,
                                  borderColor: cardBorder,
                                  color: textPrimary,
                                  fontSize: 13.5,
                                  fontWeight: '700',
                                  textAlign: 'right',
                                  fontVariant: ['tabular-nums'],
                                }}
                              />
                              <Text style={{ fontSize: 12, color: textMuted, minWidth: 64 }}>
                                % · {owedLabel}
                              </Text>
                            </View>
                          ) : splitMethod === SplitMethod.SHARES ? (
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                              <TextInput
                                value={shareInputs[p.memberId] ?? '1'}
                                onChangeText={(txt) =>
                                  setShareInputs((prev) => ({ ...prev, [p.memberId]: txt }))
                                }
                                placeholder="1"
                                placeholderTextColor={textMuted}
                                keyboardType="number-pad"
                                style={{
                                  width: 54,
                                  paddingHorizontal: 8,
                                  paddingVertical: 6,
                                  borderRadius: 11,
                                  backgroundColor: isDark ? '#0D0D10' : '#F8FAFC',
                                  borderWidth: 1,
                                  borderColor: cardBorder,
                                  color: textPrimary,
                                  fontSize: 13.5,
                                  fontWeight: '700',
                                  textAlign: 'right',
                                  fontVariant: ['tabular-nums'],
                                }}
                              />
                              <Text style={{ fontSize: 12, color: textMuted, minWidth: 64 }}>
                                sh · {owedLabel}
                              </Text>
                            </View>
                          ) : splitMethod === SplitMethod.ADJUSTMENT ? (
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                              <TextInput
                                value={adjustmentInputs[p.memberId] ?? ''}
                                onChangeText={(txt) =>
                                  setAdjustmentInputs((prev) => ({
                                    ...prev,
                                    [p.memberId]: txt,
                                  }))
                                }
                                placeholder="±0"
                                placeholderTextColor={textMuted}
                                keyboardType="numbers-and-punctuation"
                                style={{
                                  width: 70,
                                  paddingHorizontal: 8,
                                  paddingVertical: 6,
                                  borderRadius: 11,
                                  backgroundColor: isDark ? '#0D0D10' : '#F8FAFC',
                                  borderWidth: 1,
                                  borderColor: cardBorder,
                                  color: textPrimary,
                                  fontSize: 13.5,
                                  fontWeight: '700',
                                  textAlign: 'right',
                                  fontVariant: ['tabular-nums'],
                                }}
                              />
                              <Text style={{ fontSize: 12, color: textMuted, minWidth: 58 }}>
                                {owedLabel}
                              </Text>
                            </View>
                          ) : (
                            <Text
                              style={{
                                fontSize: 14,
                                fontWeight: '800',
                                color: textPrimary,
                                fontVariant: ['tabular-nums'],
                              }}
                            >
                              {owedLabel}
                            </Text>
                          )}
                        </View>
                      );
                    })}
                  </View>
                )}

                {/* Validation Status Strip */}
                {!splitResult.isValid ? (
                  <View
                    style={{
                      padding: 10,
                      borderRadius: 12,
                      backgroundColor: roseBg,
                      gap: 3,
                    }}
                  >
                    {splitResult.errors.map((err, i) => (
                      <Text key={i} style={{ fontSize: 12, color: rose, fontWeight: '600' }}>
                        • {err}
                      </Text>
                    ))}
                    {toPaiseBigInt(splitResult.remainingMinor) !== 0n ? (
                      <Text style={{ fontSize: 12, color: rose, fontWeight: '700' }}>
                        Remaining: {formatPaise(splitResult.remainingMinor, { currencySymbol: sym })}
                      </Text>
                    ) : null}
                  </View>
                ) : totalBig > 0n ? (
                  <View
                    style={{
                      paddingHorizontal: 11,
                      paddingVertical: 8,
                      borderRadius: 12,
                      backgroundColor: greenBg,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    <AppIcon name="CheckCircle2" size={14} color={green} />
                    <Text style={{ fontSize: 12, color: green, fontWeight: '700' }}>
                      Split balanced ({formatPaise(splitResult.allocatedMinor, { currencySymbol: sym })})
                    </Text>
                  </View>
                ) : null}
              </View>
              )}
            </>
          )}

          {/* Note (Optional) — at the end of the form, matching + Transaction */}
          <View
            style={{
              borderRadius: 20,
              padding: 14,
              backgroundColor: cardBg,
              borderWidth: 1,
              borderColor: cardBorder,
              gap: 8,
            }}
          >
            <Text style={{ fontSize: 12.5, fontWeight: '700', color: textMuted }}>
              Note (Optional)
            </Text>
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="Optional note (table number, split details...)"
              placeholderTextColor={textMuted}
              multiline
              style={{
                borderRadius: 12,
                backgroundColor: isDark ? '#0D0D10' : '#F8FAFC',
                borderWidth: 1,
                borderColor: cardBorder,
                paddingHorizontal: 12,
                paddingVertical: 10,
                fontSize: 16,
                color: textPrimary,
                minHeight: 46,
              }}
            />
          </View>
        </ScrollView>

        {/* Pinned Bottom Summary & Save CTA */}
        <View
          style={{
            paddingHorizontal: 16,
            paddingTop: 10,
            paddingBottom: 14,
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: hairline,
            backgroundColor: isDark ? '#000000' : '#FAFCFF',
            gap: 9,
          }}
        >
          {impactLabel ? (
            <View
              testID="split-net-impact"
              style={{
                alignSelf: 'center',
                paddingHorizontal: 12,
                paddingVertical: 5,
                borderRadius: 999,
                backgroundColor: impactLabel.bg,
              }}
            >
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: '700',
                  color: impactLabel.color,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {impactLabel.text}
              </Text>
            </View>
          ) : null}

          <TouchableOpacity
            testID="split-save-btn"
            delayPressIn={0}
            activeOpacity={0.78}
            onPress={handleSubmit}
            disabled={!canSubmit}
            style={[s.primaryBtn, { paddingVertical: 13 }, !canSubmit && { opacity: 0.45 }]}
          >
            {submitting ? (
              <ActivityIndicator size="small" color={pillTint} />
            ) : (
              <AppIcon name="Check" size={16} color={pillTint} strokeWidth={2.5} />
            )}
            <Text style={s.primaryBtnText}>
              {submitting
                ? 'Saving...'
                : editingExpense && !isDuplicate
                  ? 'Save Changes'
                  : entryKind === 'MONEY_GIVEN'
                    ? 'Save Loan'
                    : entryKind === 'PAYMENT'
                      ? 'Save Expense'
                      : entryKind === 'PAID_FOR'
                      ? 'Save'
                      : 'Save Split'}
            </Text>
          </TouchableOpacity>
        </View>

        <CalendarPickerModal
          visible={calendarOpen}
          selectedDate={occurredAt}
          minDate={new Date(2020, 0, 1)}
          maxDate={new Date()}
          onSelectDate={(d) => {
            setOccurredAt(d);
            setCalendarOpen(false);
          }}
          onClose={() => setCalendarOpen(false)}
        />
      </View>
    </AccountPageSheetModal>
  );
};
