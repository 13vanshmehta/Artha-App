import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
} from 'react-native';
import { BottomSheetModal } from '../common/BottomSheetModal';
import { AppIcon } from '../icons/AppIcon';
import { CalendarPickerModal } from '../common/CalendarPickerModal';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { toast } from '../../context/ToastContext';
import { alert } from '../../context/AlertContext';
import { describeApiError } from '../../utils/apiErrors';
import { generateClientTransactionId } from '../../utils/idempotency';
import { decimalInputToPaiseMinor, formatPaise, paiseMinorToDecimal, toPaiseBigInt } from '../../utils/money';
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
import { Avatar, GroupsModalHeader, makeSharedGroupStyles } from './GroupsSharedUI';

const EXPENSE_CATEGORIES = [
  'Food & Dining',
  'Transport',
  'Shopping',
  'Bills & Utilities',
  'Travel',
  'Entertainment',
  'Rent & Home',
  'Other',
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
  [SplitMethod.EXACT]: 'Unequally',
  [SplitMethod.PERCENTAGE]: 'By Percentages',
  [SplitMethod.SHARES]: 'By Shares',
  [SplitMethod.ADJUSTMENT]: 'By Adjustment',
  [SplitMethod.ITEMIZED]: 'Itemized',
};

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
  const { data: fetchedGroupDetail } = useGroupDetail(
    visible && contextMode === 'GROUP' ? selectedGroupId : null,
  );

  const [title, setTitle] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [currency, setCurrency] = useState('INR');
  const [category, setCategory] = useState('Food & Dining');
  const [occurredAt, setOccurredAt] = useState<Date>(new Date());
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [notes, setNotes] = useState('');
  const [receiptUrl, setReceiptUrl] = useState('');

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

  // Itemized
  const [items, setItems] = useState<Array<{ name: string; amountText: string; assignedMemberIds: string[] }>>([]);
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

  // Active participants pool from selected group or direct friend
  const activeGroup = useMemo(() => {
    if (defaultGroup && defaultGroup.id === selectedGroupId) return defaultGroup;
    if (fetchedGroupDetail && fetchedGroupDetail.id === selectedGroupId) {
      return fetchedGroupDetail;
    }
    return null;
  }, [defaultGroup, fetchedGroupDetail, selectedGroupId]);

  const allPoolMembers: SplitParticipant[] = useMemo(() => {
    if (contextMode === 'GROUP' && activeGroup) {
      // A participant's id is their userId, or the guest id for guests; the
      // expense API and expense views use the same ids.
      return activeGroup.members.map((m) => ({
        memberId: m.userId ?? m.id,
        userId: m.userId,
        displayName: m.userId === user?.id ? `${m.displayName} (You)` : m.displayName,
      }));
    }
    if (contextMode === 'DIRECT' && selectedFriendId) {
      const friend = (connectionsData?.items ?? []).find((f) => f.userId === selectedFriendId);
      const friendName =
        friend?.displayName ?? defaultDirectFriend?.displayName ?? 'Friend';
      return [
        { memberId: user?.id ?? 'me', userId: user?.id, displayName: `${user?.displayName || 'You'} (You)` },
        { memberId: selectedFriendId, userId: selectedFriendId, displayName: friendName },
      ];
    }
    return [];
  }, [contextMode, activeGroup, selectedFriendId, connectionsData?.items, defaultDirectFriend, user]);

  // Initialize form state when modal opens
  useEffect(() => {
    if (!visible) return;
    setGroupDropdownOpen(false);
    setFriendDropdownOpen(false);
    setPaidByDropdownOpen(false);
    setSplitBetweenDropdownOpen(false);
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
      const rawDate =
        editingExpense.occurredAt || expAny.expenseDate || editingExpense.createdAt;
      setOccurredAt(isDuplicate ? new Date() : new Date(rawDate));
      setNotes(editingExpense.notes ?? '');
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
      setIncludedMemberIds(
        editingExpense.splits.map(resolveParticipantId).filter(Boolean),
      );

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
        if (sp.adjustmentMinor !== undefined) adjMap[pid] = String(paiseMinorToDecimal(sp.adjustmentMinor));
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
        setCurrency(defaultGroup?.currency ?? 'INR');
      }
      setTitle('');
      setAmountInput('');
      setCategory('Food & Dining');
      setOccurredAt(new Date());
      setNotes('');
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
  }, [visible, editingExpense, isDuplicate, defaultGroup, defaultDirectFriend, groupsData?.groups, user?.id]);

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

  const handleSubmit = async () => {
    if (submitting) return;
    if (!title.trim()) {
      toast.error('Please enter a description for this expense.', 'Missing Description');
      return;
    }
    if (toPaiseBigInt(effectiveTotalMinor) <= 0n) {
      toast.error('Enter an amount greater than zero.', 'Invalid Amount');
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

    // Catch the same bill logged twice (often by two different people).
    // Skipped for edits and for an intentional "Duplicate" of an expense.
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
          message: `${d.createdByName} already added "${d.title}" for ${formatPaise(d.totalAmountMinor, {
            currencySymbol: getCurrencySymbol(d.currency),
          })} on ${when}${dupes.length > 1 ? ` (and ${dupes.length - 1} more like it)` : ''}. Add this one anyway?`,
          confirmText: 'Add anyway',
          cancelText: 'Go back',
          type: 'warning',
        });
        if (!proceed) return;
      }
    }

    setSubmitting(true);
    try {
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
      };

      if (editingExpense && !isDuplicate) {
        await sharedExpensesApi.updateExpense(editingExpense.id, payload);
        toast.success('Shared expense updated.', 'Saved');
      } else {
        await sharedExpensesApi.createExpense({
          ...payload,
          clientRequestId: generateClientTransactionId(),
        });
        toast.success('Shared expense logged.', 'Added');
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
    toPaiseBigInt(effectiveTotalMinor) > 0n &&
    payersValidation.isValid &&
    splitResult.isValid &&
    !submitting;

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="88%" maxHeight="92%">
      <View style={{ flex: 1 }}>
        <GroupsModalHeader
          title={
            editingExpense && !isDuplicate
              ? 'Edit Shared Expense'
              : isDuplicate
              ? 'Duplicate Expense'
              : 'Add Shared Expense'
          }
          onBack={onClose}
        />

        <ScrollView
          contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 48 }}
          keyboardShouldPersistTaps="handled"
        >
          {/* Context Switch (Group vs Direct) when creating */}
          {!editingExpense && !defaultGroup && !defaultDirectFriend ? (
            <View
              style={{
                flexDirection: 'row',
                backgroundColor: isDark ? c.midnightCard : c.backgroundSecondary,
                borderRadius: 12,
                padding: 4,
              }}
            >
              {(['GROUP', 'DIRECT'] as const).map((mode) => (
                <TouchableOpacity
                  key={mode}
                  onPress={() => setContextMode(mode)}
                  style={{
                    flex: 1,
                    paddingVertical: 9,
                    borderRadius: 9,
                    alignItems: 'center',
                    backgroundColor: contextMode === mode ? c.accent : 'transparent',
                  }}
                >
                  <Text
                    style={{
                      fontWeight: '700',
                      fontSize: 13,
                      color: contextMode === mode ? c.onAccent : c.textMuted,
                    }}
                  >
                    {mode === 'GROUP' ? 'Group Expense' : 'Direct with Friend'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}

          {contextMode === 'GROUP' && !editingExpense && (groupsData?.groups?.length ?? 0) > 0 ? (
            <View style={[s.card, { gap: 10 }]}>
              <Text style={s.sectionTitle}>Group</Text>
              {(() => {
                const selectedGrp =
                  (groupsData?.groups ?? []).find((g) => g.id === selectedGroupId) ??
                  groupsData?.groups?.[0];
                return (
                  <>
                    <TouchableOpacity
                      onPress={() => setGroupDropdownOpen((v) => !v)}
                      activeOpacity={0.8}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        paddingHorizontal: 12,
                        paddingVertical: 10,
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: groupDropdownOpen ? c.accent : c.border,
                        backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                        {selectedGrp ? (
                          <Avatar name={selectedGrp.name} avatarUrl={selectedGrp.imageUrl} size={24} />
                        ) : null}
                        <Text
                          style={{ fontSize: 14, fontWeight: '600', color: c.textPrimary, flex: 1 }}
                          numberOfLines={1}
                        >
                          {selectedGrp ? selectedGrp.name : 'Select a group'}
                        </Text>
                      </View>
                      <AppIcon
                        name={groupDropdownOpen ? 'ChevronUp' : 'ChevronDown'}
                        size={16}
                        color={c.textMuted}
                      />
                    </TouchableOpacity>

                    {groupDropdownOpen ? (
                      <View
                        style={{
                          borderRadius: 12,
                          borderWidth: 1,
                          borderColor: c.border,
                          backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
                          overflow: 'hidden',
                        }}
                      >
                        {(groupsData?.groups ?? []).map((grp, idx) => {
                          const active = selectedGroupId === grp.id;
                          return (
                            <TouchableOpacity
                              key={grp.id}
                              onPress={() => {
                                setSelectedGroupId(grp.id);
                                setCurrency(grp.currency || 'INR');
                                setGroupDropdownOpen(false);
                              }}
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                paddingHorizontal: 12,
                                paddingVertical: 10,
                                borderTopWidth: idx === 0 ? 0 : 1,
                                borderTopColor: c.border,
                                backgroundColor: active
                                  ? isDark
                                    ? 'rgba(249, 115, 22, 0.14)'
                                    : c.bluePale
                                  : 'transparent',
                              }}
                            >
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                                <Avatar name={grp.name} avatarUrl={grp.imageUrl} size={24} />
                                <Text
                                  style={{
                                    fontSize: 14,
                                    fontWeight: active ? '700' : '500',
                                    color: c.textPrimary,
                                    flex: 1,
                                  }}
                                  numberOfLines={1}
                                >
                                  {grp.name}
                                </Text>
                              </View>
                              {active ? <AppIcon name="Check" size={16} color={c.accent} /> : null}
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    ) : null}
                  </>
                );
              })()}
            </View>
          ) : null}

          {contextMode === 'DIRECT' && !defaultDirectFriend ? (
            <View style={[s.card, { gap: 10 }]}>
              <Text style={s.sectionTitle}>Friend</Text>
              {(() => {
                const friends = connectionsData?.items ?? [];
                const selectedFriend = friends.find((f) => f.userId === selectedFriendId);
                return (
                  <>
                    <TouchableOpacity
                      onPress={() => setFriendDropdownOpen((v) => !v)}
                      activeOpacity={0.8}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        paddingHorizontal: 12,
                        paddingVertical: 10,
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: friendDropdownOpen ? c.accent : c.border,
                        backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                        {selectedFriend ? (
                          <Avatar
                            name={selectedFriend.displayName}
                            avatarUrl={selectedFriend.avatarUrl}
                            size={24}
                          />
                        ) : (
                          <AppIcon name="User" size={18} color={c.accent} />
                        )}
                        <Text
                          style={{
                            fontSize: 14,
                            fontWeight: '600',
                            color: selectedFriend ? c.textPrimary : c.textMuted,
                            flex: 1,
                          }}
                          numberOfLines={1}
                        >
                          {selectedFriend ? selectedFriend.displayName : 'Select a friend'}
                        </Text>
                      </View>
                      <AppIcon
                        name={friendDropdownOpen ? 'ChevronUp' : 'ChevronDown'}
                        size={16}
                        color={c.textMuted}
                      />
                    </TouchableOpacity>

                    {friendDropdownOpen ? (
                      <View
                        style={{
                          borderRadius: 12,
                          borderWidth: 1,
                          borderColor: c.border,
                          backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
                          overflow: 'hidden',
                        }}
                      >
                        {friends.length === 0 ? (
                          <Text style={{ padding: 12, fontSize: 13, color: c.textMuted }}>
                            No connected friends yet.
                          </Text>
                        ) : (
                          friends.map((conn, idx) => {
                            const active = selectedFriendId === conn.userId;
                            return (
                              <TouchableOpacity
                                key={conn.userId}
                                onPress={() => {
                                  setSelectedFriendId(conn.userId);
                                  setFriendDropdownOpen(false);
                                }}
                                style={{
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  paddingHorizontal: 12,
                                  paddingVertical: 10,
                                  borderTopWidth: idx === 0 ? 0 : 1,
                                  borderTopColor: c.border,
                                  backgroundColor: active
                                    ? isDark
                                      ? 'rgba(249, 115, 22, 0.14)'
                                      : c.bluePale
                                    : 'transparent',
                                }}
                              >
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                                  <Avatar
                                    name={conn.displayName}
                                    avatarUrl={conn.avatarUrl}
                                    size={24}
                                  />
                                  <Text
                                    style={{
                                      fontSize: 14,
                                      fontWeight: active ? '700' : '500',
                                      color: c.textPrimary,
                                      flex: 1,
                                    }}
                                    numberOfLines={1}
                                  >
                                    {conn.displayName}
                                  </Text>
                                </View>
                                {active ? <AppIcon name="Check" size={16} color={c.accent} /> : null}
                              </TouchableOpacity>
                            );
                          })
                        )}
                      </View>
                    ) : null}
                  </>
                );
              })()}
            </View>
          ) : null}

          {/* Core Expense Info */}
          <View style={[s.card, { gap: 12 }]}>
            <Text style={s.sectionTitle}>Expense Details</Text>
            <TextInput
              value={title}
              onChangeText={setTitle}
              placeholder="What was this expense for?"
              placeholderTextColor={c.textMuted}
              style={s.input}
            />

            {splitMethod !== SplitMethod.ITEMIZED ? (
              <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                <View
                  style={{
                    paddingHorizontal: 14,
                    paddingVertical: 12,
                    borderRadius: 12,
                    backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
                  }}
                >
                  <Text style={{ fontSize: 16, fontWeight: '700', color: c.textPrimary }}>
                    {currency} ({sym})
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
            ) : (
              <View
                style={{
                  padding: 12,
                  borderRadius: 12,
                  backgroundColor: isDark ? c.midnightSubtle : c.bluePale,
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                }}
              >
                <Text style={{ fontSize: 13, fontWeight: '600', color: c.textPrimary }}>
                  Computed Itemized Total
                </Text>
                <Text style={{ fontSize: 16, fontWeight: '800', color: c.accent }}>
                  {formatPaise(effectiveTotalMinor, { currencySymbol: sym })}
                </Text>
              </View>
            )}

            <TouchableOpacity
              onPress={() => setCalendarOpen(true)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingVertical: 10,
                paddingHorizontal: 12,
                borderRadius: 12,
                backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <AppIcon name="Calendar" size={16} color={c.accent} />
                <Text style={{ fontSize: 14, fontWeight: '600', color: c.textPrimary }}>
                  {occurredAt.toLocaleDateString('en-IN', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })}
                </Text>
              </View>
              <Text style={{ fontSize: 12, color: c.accent, fontWeight: '600' }}>Change</Text>
            </TouchableOpacity>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {EXPENSE_CATEGORIES.map((cat) => {
                const active = category === cat;
                return (
                  <TouchableOpacity
                    key={cat}
                    onPress={() => setCategory(cat)}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 7,
                      borderRadius: 999,
                      backgroundColor: active
                        ? c.accent
                        : isDark
                        ? c.midnightSubtle
                        : c.backgroundSecondary,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '600',
                        color: active ? c.onAccent : c.textPrimary,
                      }}
                    >
                      {cat}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          {/* Paid By Dropdown (Single or Multiple Payers) */}
          {allPoolMembers.length > 0 ? (
            <View style={[s.card, { gap: 10 }]}>
              <Text style={s.sectionTitle}>Paid By</Text>
              {(() => {
                const selectedPayer = allPoolMembers.find((m) => m.memberId === singlePayerMemberId);
                const paidByLabel = multiplePayers
                  ? 'Multiple people'
                  : selectedPayer?.displayName ?? 'Select payer';
                return (
                  <>
                    <TouchableOpacity
                      onPress={() => setPaidByDropdownOpen((v) => !v)}
                      activeOpacity={0.8}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        paddingHorizontal: 12,
                        paddingVertical: 10,
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: paidByDropdownOpen ? c.accent : c.border,
                        backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                        {!multiplePayers && selectedPayer ? (
                          <Avatar name={selectedPayer.displayName} size={24} />
                        ) : (
                          <AppIcon name="Users" size={18} color={c.accent} />
                        )}
                        <Text
                          style={{ fontSize: 14, fontWeight: '600', color: c.textPrimary, flex: 1 }}
                          numberOfLines={1}
                        >
                          {paidByLabel}
                        </Text>
                      </View>
                      <AppIcon
                        name={paidByDropdownOpen ? 'ChevronUp' : 'ChevronDown'}
                        size={16}
                        color={c.textMuted}
                      />
                    </TouchableOpacity>

                    {paidByDropdownOpen ? (
                      <View
                        style={{
                          borderRadius: 12,
                          borderWidth: 1,
                          borderColor: c.border,
                          backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
                          overflow: 'hidden',
                        }}
                      >
                        {allPoolMembers.map((m, idx) => {
                          const active = !multiplePayers && singlePayerMemberId === m.memberId;
                          return (
                            <TouchableOpacity
                              key={m.memberId}
                              onPress={() => {
                                setMultiplePayers(false);
                                setSinglePayerMemberId(m.memberId);
                                setPaidByDropdownOpen(false);
                              }}
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                paddingHorizontal: 12,
                                paddingVertical: 10,
                                borderTopWidth: idx === 0 ? 0 : 1,
                                borderTopColor: c.border,
                                backgroundColor: active
                                  ? isDark
                                    ? 'rgba(249, 115, 22, 0.14)'
                                    : c.bluePale
                                  : 'transparent',
                              }}
                            >
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                                <Avatar name={m.displayName} size={24} />
                                <Text
                                  style={{
                                    fontSize: 14,
                                    fontWeight: active ? '700' : '500',
                                    color: c.textPrimary,
                                    flex: 1,
                                  }}
                                  numberOfLines={1}
                                >
                                  {m.displayName}
                                </Text>
                              </View>
                              {active ? <AppIcon name="Check" size={16} color={c.accent} /> : null}
                            </TouchableOpacity>
                          );
                        })}
                        <TouchableOpacity
                          onPress={() => {
                            setMultiplePayers(true);
                            setPaidByDropdownOpen(false);
                          }}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            paddingHorizontal: 12,
                            paddingVertical: 10,
                            borderTopWidth: 1,
                            borderTopColor: c.border,
                            backgroundColor: multiplePayers
                              ? isDark
                                ? 'rgba(249, 115, 22, 0.14)'
                                : c.bluePale
                              : 'transparent',
                          }}
                        >
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                            <AppIcon name="Users" size={18} color={c.accent} />
                            <Text
                              style={{
                                fontSize: 14,
                                fontWeight: multiplePayers ? '700' : '600',
                                color: c.accent,
                              }}
                            >
                              Multiple people
                            </Text>
                          </View>
                          {multiplePayers ? <AppIcon name="Check" size={16} color={c.accent} /> : null}
                        </TouchableOpacity>
                      </View>
                    ) : null}
                  </>
                );
              })()}

              {multiplePayers ? (
                <View style={{ gap: 8, paddingTop: 4 }}>
                  {allPoolMembers.map((m) => (
                    <View
                      key={m.memberId}
                      style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}
                    >
                      <Text style={{ fontSize: 14, color: c.textPrimary, flex: 1 }}>
                        {m.displayName}
                      </Text>
                      <TextInput
                        value={payerAmountsInput[m.memberId] ?? ''}
                        onChangeText={(txt) =>
                          setPayerAmountsInput((prev) => ({ ...prev, [m.memberId]: txt }))
                        }
                        placeholder="0.00"
                        placeholderTextColor={c.textMuted}
                        keyboardType="decimal-pad"
                        style={[s.input, { width: 110, paddingVertical: 8, textAlign: 'right' }]}
                      />
                    </View>
                  ))}
                  {!payersValidation.isValid ? (
                    <Text style={{ fontSize: 12, color: c.negative, fontWeight: '600' }}>
                      Remaining to allocate:{' '}
                      {formatPaise(payersValidation.remainingMinor, { currencySymbol: sym })}
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </View>
          ) : null}

          {/* Split Between Dropdown */}
          {allPoolMembers.length > 0 ? (
            <View style={[s.card, { gap: 10 }]}>
              <Text style={s.sectionTitle}>
                Split Between ({participants.length}/{allPoolMembers.length})
              </Text>
              <TouchableOpacity
                onPress={() => setSplitBetweenDropdownOpen((v) => !v)}
                activeOpacity={0.8}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: splitBetweenDropdownOpen ? c.accent : c.border,
                  backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                  <AppIcon name="Users" size={18} color={c.accent} />
                  <Text
                    style={{ fontSize: 14, fontWeight: '600', color: c.textPrimary, flex: 1 }}
                    numberOfLines={1}
                  >
                    {participants.length === 0
                      ? 'Select participants'
                      : participants.length === allPoolMembers.length
                        ? `All ${allPoolMembers.length} people`
                        : participants.map((p) => p.displayName).join(', ')}
                  </Text>
                </View>
                <AppIcon
                  name={splitBetweenDropdownOpen ? 'ChevronUp' : 'ChevronDown'}
                  size={16}
                  color={c.textMuted}
                />
              </TouchableOpacity>

              {splitBetweenDropdownOpen ? (
                <View
                  style={{
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: c.border,
                    backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
                    overflow: 'hidden',
                  }}
                >
                  <View
                    style={{
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      borderBottomWidth: 1,
                      borderBottomColor: c.border,
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '700', color: c.textMuted }}>
                      {participants.length} selected
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 12 }}>
                      <TouchableOpacity
                        onPress={() => setIncludedMemberIds(allPoolMembers.map((m) => m.memberId))}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '700', color: c.accent }}>
                          Select All
                        </Text>
                      </TouchableOpacity>
                      {participants.length > 0 ? (
                        <TouchableOpacity onPress={() => setIncludedMemberIds([])}>
                          <Text style={{ fontSize: 12, fontWeight: '600', color: c.textMuted }}>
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
                        onPress={() => toggleParticipant(m.memberId)}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          paddingHorizontal: 12,
                          paddingVertical: 10,
                          borderTopWidth: idx === 0 ? 0 : 1,
                          borderTopColor: c.border,
                          backgroundColor: selected
                            ? isDark
                              ? 'rgba(249, 115, 22, 0.12)'
                              : c.bluePale
                            : 'transparent',
                        }}
                      >
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                          <Avatar name={m.displayName} size={24} />
                          <Text
                            style={{
                              fontSize: 14,
                              fontWeight: selected ? '700' : '500',
                              color: selected ? c.textPrimary : c.textMuted,
                              flex: 1,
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
                            borderRadius: 6,
                            borderWidth: 1.5,
                            borderColor: selected ? c.accent : c.border,
                            backgroundColor: selected ? c.accent : 'transparent',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {selected ? <AppIcon name="Check" size={13} color={c.onAccent} /> : null}
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ) : null}
            </View>
          ) : null}

          {/* Split Method & Live Preview */}
          <View style={[s.card, { gap: 12 }]}>
            <Text style={s.sectionTitle}>Split Method</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {SPLIT_METHODS.map((method) => {
                const active = splitMethod === method;
                return (
                  <TouchableOpacity
                    key={method}
                    onPress={() => setSplitMethod(method)}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      borderRadius: 10,
                      backgroundColor: active
                        ? c.accent
                        : isDark
                        ? c.midnightSubtle
                        : c.backgroundSecondary,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color: active ? c.onAccent : c.textPrimary,
                      }}
                    >
                      {SPLIT_METHOD_LABELS[method] ?? formatSplitMethodLabel(method)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {/* Per-method inputs */}
            {splitMethod === SplitMethod.ITEMIZED ? (
              <View style={{ gap: 10 }}>
                {items.map((item, idx) => (
                  <View
                    key={idx}
                    style={{
                      padding: 10,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: c.border,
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
                        placeholderTextColor={c.textMuted}
                        style={[s.input, { flex: 1, paddingVertical: 8 }]}
                      />
                      <TextInput
                        value={item.amountText}
                        onChangeText={(txt) =>
                          setItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, amountText: txt } : x)),
                          )
                        }
                        placeholder="0.00"
                        placeholderTextColor={c.textMuted}
                        keyboardType="decimal-pad"
                        style={[s.input, { width: 95, paddingVertical: 8, textAlign: 'right' }]}
                      />
                      <TouchableOpacity
                        onPress={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                        style={{ justifyContent: 'center', paddingHorizontal: 4 }}
                      >
                        <AppIcon name="Trash2" size={16} color={c.negative} />
                      </TouchableOpacity>
                    </View>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                      {participants.map((p) => {
                        const assigned = item.assignedMemberIds.includes(p.memberId);
                        return (
                          <TouchableOpacity
                            key={p.memberId}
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
                              paddingHorizontal: 8,
                              paddingVertical: 4,
                              borderRadius: 8,
                              backgroundColor: assigned ? c.accent : c.backgroundSecondary,
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 11,
                                fontWeight: '600',
                                color: assigned ? c.onAccent : c.textMuted,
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

                <TouchableOpacity onPress={handleAddItem} style={s.secondaryBtn}>
                  <AppIcon name="Plus" size={15} color={c.textPrimary} />
                  <Text style={s.secondaryBtnText}>Add Item</Text>
                </TouchableOpacity>

                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TextInput
                    value={taxInput}
                    onChangeText={setTaxInput}
                    placeholder="Tax"
                    placeholderTextColor={c.textMuted}
                    keyboardType="decimal-pad"
                    style={[s.input, { flex: 1, paddingVertical: 8, fontSize: 13 }]}
                  />
                  <TextInput
                    value={tipInput}
                    onChangeText={setTipInput}
                    placeholder="Tip"
                    placeholderTextColor={c.textMuted}
                    keyboardType="decimal-pad"
                    style={[s.input, { flex: 1, paddingVertical: 8, fontSize: 13 }]}
                  />
                  <TextInput
                    value={serviceInput}
                    onChangeText={setServiceInput}
                    placeholder="Service"
                    placeholderTextColor={c.textMuted}
                    keyboardType="decimal-pad"
                    style={[s.input, { flex: 1, paddingVertical: 8, fontSize: 13 }]}
                  />
                  <TextInput
                    value={discountInput}
                    onChangeText={setDiscountInput}
                    placeholder="Discount"
                    placeholderTextColor={c.textMuted}
                    keyboardType="decimal-pad"
                    style={[s.input, { flex: 1, paddingVertical: 8, fontSize: 13 }]}
                  />
                </View>

                <TouchableOpacity
                  onPress={() =>
                    setExtraAllocMode((m) => (m === 'PROPORTIONAL' ? 'EQUAL' : 'PROPORTIONAL'))
                  }
                >
                  <Text style={{ fontSize: 12, color: c.accent, fontWeight: '600' }}>
                    Extra charges allocation: {extraAllocMode} (tap to toggle)
                  </Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={{ gap: 8 }}>
                {participants.map((p) => {
                  const sp = splitResult.splits.find((x) => x.memberId === p.memberId);
                  const owedLabel = formatPaise(sp?.owedAmountMinor ?? '0', { currencySymbol: sym });
                  return (
                    <View
                      key={p.memberId}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                      }}
                    >
                      <Text style={{ fontSize: 14, color: c.textPrimary, flex: 1 }}>
                        {p.displayName}
                      </Text>

                      {splitMethod === SplitMethod.EXACT ? (
                        <TextInput
                          value={exactInputs[p.memberId] ?? ''}
                          onChangeText={(txt) =>
                            setExactInputs((prev) => ({ ...prev, [p.memberId]: txt }))
                          }
                          placeholder="0.00"
                          placeholderTextColor={c.textMuted}
                          keyboardType="decimal-pad"
                          style={[s.input, { width: 105, paddingVertical: 7, textAlign: 'right' }]}
                        />
                      ) : splitMethod === SplitMethod.PERCENTAGE ? (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <TextInput
                            value={percentInputs[p.memberId] ?? ''}
                            onChangeText={(txt) =>
                              setPercentInputs((prev) => ({ ...prev, [p.memberId]: txt }))
                            }
                            placeholder="0"
                            placeholderTextColor={c.textMuted}
                            keyboardType="decimal-pad"
                            style={[s.input, { width: 72, paddingVertical: 7, textAlign: 'right' }]}
                          />
                          <Text style={{ fontSize: 13, color: c.textMuted }}>% ({owedLabel})</Text>
                        </View>
                      ) : splitMethod === SplitMethod.SHARES ? (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <TextInput
                            value={shareInputs[p.memberId] ?? '1'}
                            onChangeText={(txt) =>
                              setShareInputs((prev) => ({ ...prev, [p.memberId]: txt }))
                            }
                            placeholder="1"
                            placeholderTextColor={c.textMuted}
                            keyboardType="number-pad"
                            style={[s.input, { width: 60, paddingVertical: 7, textAlign: 'right' }]}
                          />
                          <Text style={{ fontSize: 13, color: c.textMuted }}>sh ({owedLabel})</Text>
                        </View>
                      ) : splitMethod === SplitMethod.ADJUSTMENT ? (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <TextInput
                            value={adjustmentInputs[p.memberId] ?? ''}
                            onChangeText={(txt) =>
                              setAdjustmentInputs((prev) => ({ ...prev, [p.memberId]: txt }))
                            }
                            placeholder="+/- 0"
                            placeholderTextColor={c.textMuted}
                            keyboardType="numbers-and-punctuation"
                            style={[s.input, { width: 80, paddingVertical: 7, textAlign: 'right' }]}
                          />
                          <Text style={{ fontSize: 13, color: c.textMuted }}>({owedLabel})</Text>
                        </View>
                      ) : (
                        <Text style={{ fontSize: 14, fontWeight: '700', color: c.textPrimary }}>
                          {owedLabel}
                        </Text>
                      )}
                    </View>
                  );
                })}
              </View>
            )}

            {/* Real-time remaining / validation feedback */}
            {!splitResult.isValid ? (
              <View
                style={{
                  padding: 10,
                  borderRadius: 10,
                  backgroundColor: c.negativeBg,
                  gap: 4,
                }}
              >
                {splitResult.errors.map((err, i) => (
                  <Text key={i} style={{ fontSize: 12, color: c.negative, fontWeight: '600' }}>
                    • {err}
                  </Text>
                ))}
                {toPaiseBigInt(splitResult.remainingMinor) !== 0n ? (
                  <Text style={{ fontSize: 12, color: c.negative, fontWeight: '700' }}>
                    Remaining: {formatPaise(splitResult.remainingMinor, { currencySymbol: sym })}
                  </Text>
                ) : null}
              </View>
            ) : (
              <View
                style={{
                  padding: 10,
                  borderRadius: 10,
                  backgroundColor: c.positiveBg,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <AppIcon name="CheckCircle2" size={15} color={c.positive} />
                <Text style={{ fontSize: 12, color: c.positive, fontWeight: '700' }}>
                  Split balanced ({formatPaise(splitResult.allocatedMinor, { currencySymbol: sym })})
                </Text>
              </View>
            )}
          </View>

          <TouchableOpacity
            onPress={handleSubmit}
            disabled={!canSubmit}
            style={[s.primaryBtn, !canSubmit && { opacity: 0.5 }]}
          >
            <Text style={s.primaryBtnText}>
              {submitting
                ? 'Saving...'
                : editingExpense && !isDuplicate
                ? 'Save Changes'
                : 'Save Expense'}
            </Text>
          </TouchableOpacity>
        </ScrollView>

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
    </BottomSheetModal>
  );
};
