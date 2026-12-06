import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import { BottomSheetModal } from '../common/BottomSheetModal';
import { AppIcon } from '../icons/AppIcon';
import { useTheme } from '../../context/ThemeContext';
import { toast } from '../../context/ToastContext';
import { describeApiError } from '../../utils/apiErrors';
import { formatPaise } from '../../utils/money';
import { getCurrencySymbol } from '../../utils/splitCalculator';
import { sharedExpensesApi } from '../../api/sharedExpenses';
import { balancesAndSettlementsApi } from '../../api/balancesAndSettlements';
import { GroupCategory, SettlementView, SharedExpenseView } from '../../api/groupsTypes';
import { groupsQueryKeys, useFriendDetail, useGroupsList } from '../../hooks/useGroupsQueries';
import { queryClient } from '../../state/queryClient';
import {
  Avatar,
  BalanceSummaryText,
  GROUP_CATEGORY_META,
  GroupsEmptyState,
  GroupsErrorState,
  GroupsLoadingBlock,
  makeSharedGroupStyles,
} from './GroupsSharedUI';
import { SettleUpPrefill } from './BalancesAndSettleModals';

interface FriendDetailModalProps {
  visible: boolean;
  userId: string | null;
  onClose: () => void;
  onAddDirectExpense: (friend: { userId: string; displayName: string }) => void;
  onSettleUp: (prefill: SettleUpPrefill) => void;
  onOpenExpense: (expenseId: string) => void;
  onOpenGroup: (groupId: string) => void;
  onOpenSettlement: (settlement: SettlementView) => void;
  onOpenProfile: (userId: string) => void;
}

export const FriendDetailModal: React.FC<FriendDetailModalProps> = ({
  visible,
  userId,
  onClose,
  onAddDirectExpense,
  onSettleUp,
  onOpenExpense,
  onOpenGroup,
  onOpenSettlement,
  onOpenProfile,
}) => {
  const { colors: c, isDark } = useTheme();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const { data: friend, isLoading, isError, error, refetch } = useFriendDetail(
    visible ? userId : null,
  );
  const { data: groupsListData } = useGroupsList(false);
  const [expenses, setExpenses] = useState<SharedExpenseView[]>([]);
  const [settlements, setSettlements] = useState<SettlementView[]>([]);
  const [breakdownExpanded, setBreakdownExpanded] = useState(true);

  const groupMetaById = useMemo(() => {
    const map = new Map<string, { dateIso: string; category: GroupCategory }>();
    for (const g of groupsListData?.groups ?? []) {
      map.set(g.id, {
        dateIso: g.lastActivityAt || g.updatedAt || g.createdAt,
        category: g.category,
      });
    }
    return map;
  }, [groupsListData?.groups]);

  const monthWiseGroups = useMemo(() => {
    const groupBalances = friend?.groupBalances ?? [];
    const enriched = groupBalances.map((gb) => {
      const meta = groupMetaById.get(gb.groupId);
      const dateObj = meta?.dateIso ? new Date(meta.dateIso) : null;
      const validDate = dateObj && !Number.isNaN(dateObj.getTime()) ? dateObj : null;
      return {
        ...gb,
        dateObj: validDate,
        monthKey: validDate
          ? `${validDate.getFullYear()}-${String(validDate.getMonth() + 1).padStart(2, '0')}`
          : '0000-00',
        monthLabel: validDate
          ? validDate.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
          : 'Shared Groups',
        dayMonth: validDate
          ? validDate.toLocaleDateString('en-IN', { month: 'short' })
          : '—',
        dayNum: validDate ? String(validDate.getDate()).padStart(2, '0') : '—',
        category: meta?.category ?? gb.groupCategory,
      };
    });

    enriched.sort((a, b) => (b.dateObj?.getTime() ?? 0) - (a.dateObj?.getTime() ?? 0));

    const sections: Array<{
      monthKey: string;
      monthLabel: string;
      items: typeof enriched;
    }> = [];
    for (const item of enriched) {
      const last = sections[sections.length - 1];
      if (last && last.monthKey === item.monthKey) {
        last.items.push(item);
      } else {
        sections.push({
          monthKey: item.monthKey,
          monthLabel: item.monthLabel,
          items: [item],
        });
      }
    }
    return sections;
  }, [friend, groupMetaById]);

  const loadHistory = useCallback(async () => {
    if (!userId) return;
    try {
      const [expRes, setRes] = await Promise.all([
        sharedExpensesApi.listFriendExpenses(userId),
        balancesAndSettlementsApi.listSettlements({ friendUserId: userId }),
      ]);
      setExpenses(expRes.items);
      setSettlements(setRes.items);
    } catch {}
  }, [userId]);

  useEffect(() => {
    if (visible && userId) {
      loadHistory();
    }
  }, [visible, userId, loadHistory]);

  useEffect(() => {
    if (!userId) return;
    const unsub = queryClient.subscribe(groupsQueryKeys.friendExpenses(userId), () => {
      loadHistory();
      refetch();
    });
    return unsub;
  }, [userId, loadHistory, refetch]);

  const handleSendReminder = async () => {
    if (!friend) return;
    const owed = (friend.netAcrossAllByCurrency ?? []).find((b) => b.direction === 'YOU_ARE_OWED');
    if (!owed) {
      toast.info('This friend does not currently owe you.', 'No Balance Owed');
      return;
    }
    try {
      await sharedExpensesApi.sendPaymentReminder({
        targetUserId: friend.user.id,
        currency: owed.currency,
        amountMinor: owed.netMinor.replace('-', ''),
      });
      toast.success(`Payment reminder sent to ${friend.user.displayName}.`, 'Reminder Sent');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'send payment reminder');
      toast.error(message, title);
    }
  };

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="88%" maxHeight="90%">
      <View style={{ flex: 1 }}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 40 }}
        >
          {/* Artha-themed Profile Banner Header (inside ScrollView so overlapping avatar is never clipped) */}
          <View
            style={{
              backgroundColor: isDark ? c.navyPrimary : c.heroGradientStart,
              paddingTop: 12,
              paddingBottom: 48,
              paddingHorizontal: 16,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              overflow: 'hidden',
            }}
          >
            {/* Subtle decorative accent ring */}
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                right: -32,
                top: -28,
                width: 130,
                height: 130,
                borderRadius: 65,
                backgroundColor: 'rgba(255, 255, 255, 0.06)',
              }}
            />

            <TouchableOpacity
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Go back"
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              style={{
                width: 38,
                height: 38,
                borderRadius: 19,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: 'rgba(255, 255, 255, 0.16)',
              }}
            >
              <AppIcon name="ChevronLeft" size={20} color="#FFFFFF" />
            </TouchableOpacity>

            {friend?.user ? (
              <TouchableOpacity
                onPress={() => onOpenProfile(friend.user.id)}
                accessibilityLabel="View user profile or remove friend"
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 19,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: 'rgba(255, 255, 255, 0.16)',
                }}
              >
                <AppIcon name="User" size={18} color="#FFFFFF" />
              </TouchableOpacity>
            ) : (
              <View style={{ width: 38 }} />
            )}
          </View>

          {isLoading ? (
            <View style={{ padding: 16 }}>
              <GroupsLoadingBlock variant="profile" />
            </View>
          ) : isError ? (
            <View style={{ padding: 16 }}>
              <GroupsErrorState
                message={error?.message || 'Unable to load friend details.'}
                onRetry={() => refetch()}
              />
            </View>
          ) : friend?.user ? (
            <>
              {/* Overlapping Avatar + Name + Overall Summary */}
              <View style={{ paddingHorizontal: 18, marginTop: -36, gap: 10 }}>
                <View
                  style={{
                    width: 76,
                    height: 76,
                    borderRadius: 38,
                    backgroundColor: isDark ? c.midnight : c.surface,
                    padding: 4,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Avatar
                    name={friend.user.displayName}
                    avatarUrl={friend.user.avatarUrl}
                    size={68}
                  />
                </View>

                <View style={{ gap: 2 }}>
                  <Text style={{ fontSize: 22, fontWeight: '800', color: c.textPrimary }}>
                    {friend.user.displayName}
                  </Text>
                  {friend.user.username ? (
                    <Text style={{ fontSize: 13, color: c.textMuted, fontWeight: '500' }}>
                      @{friend.user.username}
                    </Text>
                  ) : null}
                </View>

                {/* Overall Balance Line + Expandable Breakdown */}
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={() => setBreakdownExpanded((v) => !v)}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginTop: 2,
                  }}
                >
                  <View style={{ flex: 1, gap: 2 }}>
                    {(friend.netAcrossAllByCurrency ?? []).length === 0 ? (
                      <Text style={{ fontSize: 15, fontWeight: '700', color: c.textMuted }}>
                        All settled up overall
                      </Text>
                    ) : (
                      (friend.netAcrossAllByCurrency ?? []).map((b) => {
                        const sym = getCurrencySymbol(b.currency);
                        const absAmt = formatPaise(
                          b.netMinor.startsWith('-') ? b.netMinor.slice(1) : b.netMinor,
                          { currencySymbol: sym },
                        );
                        if (b.direction === 'SETTLED') {
                          return (
                            <Text
                              key={b.currency}
                              style={{ fontSize: 15, fontWeight: '700', color: c.textMuted }}
                            >
                              All settled up overall
                            </Text>
                          );
                        }
                        const isOwed = b.direction === 'YOU_ARE_OWED';
                        return (
                          <Text
                            key={b.currency}
                            style={{
                              fontSize: 15,
                              fontWeight: '700',
                              color: isOwed ? c.positive : c.negative,
                            }}
                          >
                            {isOwed
                              ? `Overall, you'll get back ${absAmt}`
                              : `Overall, you need to pay ${absAmt}`}
                          </Text>
                        );
                      })
                    )}
                  </View>
                  {((friend.groupBalances ?? []).length > 0 || (friend.directBalancesByCurrency ?? []).length > 0) ? (
                    <AppIcon
                      name={breakdownExpanded ? 'ChevronUp' : 'ChevronDown'}
                      size={18}
                      color={c.textMuted}
                    />
                  ) : null}
                </TouchableOpacity>

                {breakdownExpanded &&
                ((friend.groupBalances ?? []).some((g) =>
                  (g.balancesByCurrency ?? []).some((b) => b.direction !== 'SETTLED'),
                ) ||
                  (friend.directBalancesByCurrency ?? []).some((b) => b.direction !== 'SETTLED')) ? (
                  <View
                    style={{
                      borderLeftWidth: 2,
                      borderLeftColor: c.border,
                      paddingLeft: 12,
                      gap: 5,
                      marginTop: 2,
                    }}
                  >
                    {(friend.directBalancesByCurrency ?? [])
                      .filter((b) => b.direction !== 'SETTLED')
                      .map((b) => {
                        const sym = getCurrencySymbol(b.currency);
                        const absAmt = formatPaise(
                          b.netMinor.startsWith('-') ? b.netMinor.slice(1) : b.netMinor,
                          { currencySymbol: sym },
                        );
                        const isOwed = b.direction === 'YOU_ARE_OWED';
                        return (
                          <Text key={`direct-${b.currency}`} style={{ fontSize: 13, color: c.textSecondary }}>
                            {isOwed
                              ? `${friend.user.displayName} needs to pay you `
                              : `You need to pay ${friend.user.displayName} `}
                            <Text style={{ fontWeight: '700', color: isOwed ? c.positive : c.negative }}>
                              {absAmt}
                            </Text>
                            {' in Direct expenses'}
                          </Text>
                        );
                      })}

                    {(friend.groupBalances ?? []).map((gb) =>
                      (gb.balancesByCurrency ?? [])
                        .filter((b) => b.direction !== 'SETTLED')
                        .map((b) => {
                          const sym = getCurrencySymbol(b.currency);
                          const absAmt = formatPaise(
                            b.netMinor.startsWith('-') ? b.netMinor.slice(1) : b.netMinor,
                            { currencySymbol: sym },
                          );
                          const isOwed = b.direction === 'YOU_ARE_OWED';
                          return (
                            <Text
                              key={`${gb.groupId}-${b.currency}`}
                              style={{ fontSize: 13, color: c.textSecondary }}
                            >
                              {isOwed
                                ? `${friend.user.displayName} needs to pay you `
                                : `You need to pay ${friend.user.displayName} `}
                              <Text
                                style={{
                                  fontWeight: '700',
                                  color: isOwed ? c.positive : c.negative,
                                }}
                              >
                                {absAmt}
                              </Text>
                              {` in "${gb.groupName}"`}
                            </Text>
                          );
                        }),
                    )}
                  </View>
                ) : null}
              </View>

              {/* Action Pills Row (no floating buttons) */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{
                  paddingHorizontal: 18,
                  paddingVertical: 16,
                  gap: 10,
                }}
              >
                <TouchableOpacity
                  onPress={() => {
                    const first = (friend.netAcrossAllByCurrency ?? [])[0];
                    onSettleUp({
                      toUserId: friend.user.id,
                      amountMinor: first ? first.netMinor.replace('-', '') : undefined,
                      currency: first?.currency ?? 'INR',
                    });
                  }}
                  activeOpacity={0.85}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    paddingHorizontal: 16,
                    paddingVertical: 10,
                    borderRadius: 999,
                    backgroundColor: c.accent,
                  }}
                >
                  <AppIcon name="Check" size={15} color={c.onAccent} />
                  <Text style={{ fontSize: 13, fontWeight: '700', color: c.onAccent }}>
                    Settle up
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={handleSendReminder}
                  activeOpacity={0.85}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    paddingHorizontal: 16,
                    paddingVertical: 10,
                    borderRadius: 999,
                    backgroundColor: isDark ? c.midnightCard : c.surface,
                    borderWidth: 1,
                    borderColor: c.border,
                  }}
                >
                  <AppIcon name="Bell" size={15} color={c.textPrimary} />
                  <Text style={{ fontSize: 13, fontWeight: '700', color: c.textPrimary }}>
                    Remind
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() =>
                    onAddDirectExpense({
                      userId: friend.user.id,
                      displayName: friend.user.displayName,
                    })
                  }
                  activeOpacity={0.85}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    paddingHorizontal: 16,
                    paddingVertical: 10,
                    borderRadius: 999,
                    backgroundColor: isDark ? c.midnightCard : c.surface,
                    borderWidth: 1,
                    borderColor: c.border,
                  }}
                >
                  <AppIcon name="Plus" size={15} color={c.textPrimary} />
                  <Text style={{ fontSize: 13, fontWeight: '700', color: c.textPrimary }}>
                    Split Expense
                  </Text>
                </TouchableOpacity>
              </ScrollView>

              {/* Month-wise Shared Groups */}
              <View style={{ paddingHorizontal: 18, gap: 14 }}>
                {monthWiseGroups.length === 0 ? (
                  <GroupsEmptyState
                    icon="Users"
                    title="No shared groups yet"
                    description="Add this friend to a group or record a direct split expense."
                  />
                ) : (
                  monthWiseGroups.map((section) => (
                    <View key={section.monthKey} style={{ gap: 10 }}>
                      <Text
                        style={{
                          fontSize: 13,
                          fontWeight: '800',
                          color: c.textSecondary,
                          letterSpacing: 0.2,
                        }}
                      >
                        {section.monthLabel}
                      </Text>

                      {section.items.map((gb) => {
                        const catMeta =
                          GROUP_CATEGORY_META[gb.category] ??
                          GROUP_CATEGORY_META[GroupCategory.OTHER];
                        return (
                          <TouchableOpacity
                            key={gb.groupId}
                            onPress={() => {
                              onClose();
                              onOpenGroup(gb.groupId);
                            }}
                            activeOpacity={0.85}
                            style={[
                              s.card,
                              {
                                flexDirection: 'row',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                padding: 12,
                                gap: 10,
                              },
                            ]}
                          >
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
                              {/* Day column */}
                              <View style={{ width: 32, alignItems: 'center' }}>
                                <Text style={{ fontSize: 11, fontWeight: '600', color: c.textMuted }}>
                                  {gb.dayMonth}
                                </Text>
                                <Text style={{ fontSize: 15, fontWeight: '800', color: c.textPrimary }}>
                                  {gb.dayNum}
                                </Text>
                              </View>

                              {/* Group category icon tile */}
                              <View
                                style={{
                                  width: 42,
                                  height: 42,
                                  borderRadius: 12,
                                  backgroundColor: isDark ? c.midnightSubtle : c.surfacePaleBlue,
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                <AppIcon name={catMeta.icon} size={20} color={c.accent} />
                              </View>

                              {/* Group name + subtitle */}
                              <View style={{ flex: 1 }}>
                                <Text
                                  style={{ fontSize: 15, fontWeight: '700', color: c.textPrimary }}
                                  numberOfLines={1}
                                >
                                  {gb.groupName}
                                </Text>
                                <Text style={{ fontSize: 12, color: c.textMuted }}>
                                  Shared group
                                </Text>
                              </View>
                            </View>

                            {/* Borrowed / Lent / Settled */}
                            <View style={{ alignItems: 'flex-end' }}>
                              {gb.balancesByCurrency.length === 0 ? (
                                <BalanceSummaryText
                                  amountMinor="0"
                                  currency="INR"
                                  direction="SETTLED"
                                  variant="lentBorrowed"
                                  compact
                                />
                              ) : (
                                gb.balancesByCurrency.map((b) => (
                                  <BalanceSummaryText
                                    key={b.currency}
                                    amountMinor={b.netMinor}
                                    currency={b.currency}
                                    direction={b.direction}
                                    variant="lentBorrowed"
                                    compact
                                  />
                                ))
                              )}
                            </View>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  ))
                )}

                {/* Shared Expenses */}
                <Text style={[s.sectionTitle, { marginTop: 6 }]}>Shared Expenses</Text>
                {expenses.length === 0 ? (
                  <GroupsEmptyState
                    icon="Receipt"
                    title="No shared expenses yet"
                    description="Add a direct expense with this friend to get started."
                  />
                ) : (
                  expenses.map((exp) => {
                    const sym = getCurrencySymbol(exp.currency);
                    return (
                      <TouchableOpacity
                        key={exp.id}
                        onPress={() => onOpenExpense(exp.id)}
                        style={[
                          s.card,
                          { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
                        ]}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: 15, fontWeight: '700', color: c.textPrimary }}>
                            {exp.title}
                          </Text>
                          <Text style={{ fontSize: 12, color: c.textMuted }}>
                            {exp.groupName ?? 'Direct'} •{' '}
                            {new Date(exp.occurredAt).toLocaleDateString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                            })}
                          </Text>
                        </View>
                        <Text style={{ fontSize: 14, fontWeight: '700', color: c.textPrimary }}>
                          {formatPaise(exp.totalAmountMinor, { currencySymbol: sym })}
                        </Text>
                      </TouchableOpacity>
                    );
                  })
                )}

                {/* Settlements */}
                {settlements.length > 0 ? (
                  <>
                    <Text style={[s.sectionTitle, { marginTop: 6 }]}>Settlements</Text>
                    {settlements.map((st) => (
                      <TouchableOpacity
                        key={st.id}
                        onPress={() => onOpenSettlement(st)}
                        style={[
                          s.card,
                          { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
                        ]}
                      >
                        <View>
                          <Text style={{ fontSize: 14, fontWeight: '600', color: c.textPrimary }}>
                            {st.fromDisplayName} paid {st.toDisplayName}
                          </Text>
                          <Text style={{ fontSize: 12, color: c.textMuted }}>{st.paymentMethod}</Text>
                        </View>
                        <Text style={{ fontSize: 14, fontWeight: '700', color: c.positive }}>
                          {formatPaise(st.amountMinor, {
                            currencySymbol: getCurrencySymbol(st.currency),
                          })}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </>
                ) : null}
              </View>
            </>
          ) : null}
        </ScrollView>
      </View>
    </BottomSheetModal>
  );
};
