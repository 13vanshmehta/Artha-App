import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { BottomSheetModal } from '../common/BottomSheetModal';
import { AppIcon } from '../icons/AppIcon';
import { useRequests } from './RequestSheet';
import { paidForLabel } from '../../utils/paidFor';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { toast } from '../../context/ToastContext';
import { alert } from '../../context/AlertContext';
import { describeApiError } from '../../utils/apiErrors';
import { formatPaise } from '../../utils/money';
import { getCurrencySymbol } from '../../utils/splitCalculator';
import { sharedExpensesApi } from '../../api/sharedExpenses';
import { balancesAndSettlementsApi } from '../../api/balancesAndSettlements';
import { socialApi } from '../../api/social';
import { groupsApi } from '../../api/groups';
import {
  ConnectionStatus,
  GroupCategory,
  PublicUserProfile,
  SettlementView,
  SharedExpenseView,
} from '../../api/groupsTypes';
import {
  groupsQueryKeys,
  invalidateAllSocialViews,
  useConnections,
  useFriendDetail,
  useGroupsList,
} from '../../hooks/useGroupsQueries';
import { queryClient } from '../../state/queryClient';
import { ProfileCardPopup, ProfileCardPopupData } from './ProfileCardPopup';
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
import { FriendHero } from './FriendHero';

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
  onOpenChat?: (userId: string) => void;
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
  onOpenChat,
}) => {
  const requests = useRequests();
  const { user: me } = useAuth();
  const [addToGroupOpen, setAddToGroupOpen] = useState(false);
  const [addingGroupId, setAddingGroupId] = useState<string | null>(null);
  const { colors: c, isDark } = useTheme();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const { data: friend, isLoading, isError, error, refetch } = useFriendDetail(
    visible ? userId : null,
  );
  const { data: groupsListData } = useGroupsList(false);
  const { data: acceptedConnectionsData } = useConnections();
  const [expenses, setExpenses] = useState<SharedExpenseView[]>([]);
  const [settlements, setSettlements] = useState<SettlementView[]>([]);
  const [publicProfile, setPublicProfile] = useState<PublicUserProfile | null>(null);
  const [publicProfileLoading, setPublicProfileLoading] = useState(false);
  const [publicProfileError, setPublicProfileError] = useState<string | null>(null);
  const [connectionBusy, setConnectionBusy] = useState(false);
  const [showFullDetail, setShowFullDetail] = useState(false);
  const [sheetTransitioning, setSheetTransitioning] = useState(false);

  const loadPublicProfile = useCallback(async () => {
    if (!userId) return;
    setPublicProfileLoading(true);
    setPublicProfileError(null);
    try {
      const p = await socialApi.getUserProfile(userId);
      setPublicProfile(p);
    } catch (err: any) {
      setPublicProfileError(describeApiError(err, 'load profile').message);
    } finally {
      setPublicProfileLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    setShowFullDetail(false);
    setSheetTransitioning(false);
  }, [visible, userId]);

  useEffect(() => {
    if (!visible || !userId) {
      setPublicProfile(null);
      setPublicProfileError(null);
      return;
    }
    const status = friend?.user?.connectionStatus;
    if (!status || status !== ConnectionStatus.CONNECTED) {
      loadPublicProfile();
    }
  }, [visible, userId, friend?.user?.connectionStatus, loadPublicProfile]);

  const isAlreadyFriend = useMemo(() => {
    if (!userId) return false;
    if (
      friend?.user?.connectionStatus === ConnectionStatus.CONNECTED ||
      publicProfile?.connectionStatus === ConnectionStatus.CONNECTED
    ) {
      return true;
    }
    const list = acceptedConnectionsData?.items ?? [];
    return list.some((conn) => conn.userId === userId);
  }, [userId, friend?.user?.connectionStatus, publicProfile?.connectionStatus, acceptedConnectionsData]);

  const showProfilePopup = Boolean(
    visible && !showFullDetail && !isAlreadyFriend && !sheetTransitioning,
  );

  const popupProfile: ProfileCardPopupData | null = useMemo(() => {
    if (publicProfile) {
      return {
        id: publicProfile.id,
        displayName: publicProfile.displayName,
        username: publicProfile.username,
        avatarUrl: publicProfile.avatarUrl,
        connectionStatus: publicProfile.connectionStatus,
        requestId: publicProfile.requestId,
        mutualGroupsCount: publicProfile.mutualGroupsCount,
        shareUrl: publicProfile.shareUrl,
      };
    }
    if (friend?.user) {
      return {
        id: friend.user.id,
        displayName: friend.user.displayName,
        username: friend.user.username,
        avatarUrl: friend.user.avatarUrl,
        connectionStatus: friend.user.connectionStatus,
        requestId: friend.user.requestId,
        mutualGroupsCount: (friend.groupBalances ?? []).length,
      };
    }
    return null;
  }, [publicProfile, friend]);

  const handleConnectionAction = useCallback(
    async (
      action: 'connect' | 'cancel' | 'accept' | 'decline' | 'block' | 'unblock' | 'view_profile',
    ) => {
      if (action === 'view_profile') {
        if (Platform.OS === 'ios') {
          setSheetTransitioning(true);
          setTimeout(() => {
            setShowFullDetail(true);
            setSheetTransitioning(false);
          }, 240);
        } else {
          setShowFullDetail(true);
        }
        return;
      }
      if (!popupProfile || connectionBusy) return;

      if (action === 'block') {
        const ok = await alert.confirm({
          title: `Block ${popupProfile.displayName}?`,
          message: 'Blocking removes any connection and prevents future friend requests.',
          confirmText: 'Block',
          cancelText: 'Cancel',
          type: 'danger',
        });
        if (!ok) return;
      }

      if (action === 'cancel') {
        const ok = await alert.confirm({
          title: 'Cancel friend request?',
          message: `Withdraw your pending friend request to ${popupProfile.displayName}?`,
          confirmText: 'Cancel Request',
          cancelText: 'Keep',
          type: 'danger',
        });
        if (!ok) return;
      }

      setConnectionBusy(true);
      try {
        if (action === 'connect') {
          const req = await socialApi.sendConnectionRequest(popupProfile.id);
          setPublicProfile((prev) =>
            prev
              ? { ...prev, connectionStatus: ConnectionStatus.REQUEST_SENT, requestId: req.id }
              : prev,
          );
          toast.success(`Friend request sent to ${popupProfile.displayName}.`, 'Request Sent');
        } else if (action === 'cancel' && popupProfile.requestId) {
          await socialApi.cancelConnectionRequest(popupProfile.requestId);
          setPublicProfile((prev) =>
            prev ? { ...prev, connectionStatus: ConnectionStatus.NONE, requestId: null } : prev,
          );
          toast.success('Friend request cancelled.', 'Cancelled');
        } else if (action === 'accept' && popupProfile.requestId) {
          await socialApi.acceptConnectionRequest(popupProfile.requestId);
          setPublicProfile((prev) =>
            prev
              ? { ...prev, connectionStatus: ConnectionStatus.CONNECTED, requestId: null }
              : prev,
          );
          toast.success(`You are now connected with ${popupProfile.displayName}.`, 'Connected');
        } else if (action === 'decline' && popupProfile.requestId) {
          await socialApi.declineConnectionRequest(popupProfile.requestId);
          setPublicProfile((prev) =>
            prev ? { ...prev, connectionStatus: ConnectionStatus.NONE, requestId: null } : prev,
          );
          toast.success('Friend request declined.', 'Declined');
        } else if (action === 'block') {
          await socialApi.blockUser(popupProfile.id);
          setPublicProfile((prev) =>
            prev
              ? { ...prev, connectionStatus: ConnectionStatus.BLOCKED, requestId: null }
              : prev,
          );
          toast.success(`${popupProfile.displayName} blocked.`, 'Blocked');
        } else if (action === 'unblock') {
          await socialApi.unblockUser(popupProfile.id);
          setPublicProfile((prev) =>
            prev ? { ...prev, connectionStatus: ConnectionStatus.NONE, requestId: null } : prev,
          );
          toast.success(`${popupProfile.displayName} unblocked.`, 'Unblocked');
        } else {
          await loadPublicProfile();
        }
        invalidateAllSocialViews();
        refetch();
      } catch (err: any) {
        const { title, message } = describeApiError(err, 'update connection');
        toast.error(message, title);
      } finally {
        setConnectionBusy(false);
      }
    },
    [popupProfile, connectionBusy, loadPublicProfile, refetch],
  );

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
    } catch { }
  }, [userId]);

  useEffect(() => {
    if (visible && userId) {
      loadHistory();
    }
  }, [visible, userId, loadHistory]);

  useEffect(() => {
    if (!userId) return;
    const unsub = queryClient.subscribe(groupsQueryKeys.friendExpenses(userId), () => {
      const entry = queryClient.getEntry(groupsQueryKeys.friendExpenses(userId));
      if (!entry.isStale || entry.status === 'loading') return;
      loadHistory();
      refetch();
    });
    return unsub;
  }, [userId, loadHistory, refetch]);

  // Groups you are in that this friend is not in yet.
  const addableGroups = useMemo(() => {
    const shared = new Set((friend?.groupBalances ?? []).map((g) => g.groupId));
    const friendId = friend?.user.id;
    return (groupsListData?.groups ?? []).filter(
      (g) => !g.isArchived && !shared.has(g.id) && !(g.membersPreview ?? []).some((m) => m.userId === friendId),
    );
  }, [friend, groupsListData]);

  const addFriendToGroup = async (groupId: string, groupName: string) => {
    if (!friend || addingGroupId) return;
    setAddingGroupId(groupId);
    try {
      await groupsApi.addMember(groupId, { userId: friend.user.id });
      toast.success(`${friend.user.displayName} was added to ${groupName}.`, 'Added to group');
      setAddToGroupOpen(false);
      queryClient.invalidateQueries(['groups']);
      queryClient.invalidateQueries(groupsQueryKeys.groupDetail(groupId));
      queryClient.invalidateQueries(groupsQueryKeys.friendDetail(friend.user.id));
    } catch (err: any) {
      const status = err?.status ?? err?.response?.status;
      const message =
        status === 403 && err?.errorCode !== 'USER_BLOCKED'
          ? `Only admins of ${groupName} can add people. Ask an admin to add them.`
          : describeApiError(err, 'add to group').message;
      toast.error(message, 'Could not add');
    } finally {
      setAddingGroupId(null);
    }
  };

  const handleSendReminder = async () => {
    if (!friend) return;
    const owed = (friend.netAcrossAllByCurrency ?? []).find((b) => b.direction === 'YOU_ARE_OWED');
    if (!owed) {
      toast.info('This friend does not currently owe you.', 'No Balance Owed');
      return;
    }
    requests.open({ debtorId: friend.user.id, currency: owed.currency });
  };

  if (sheetTransitioning) {
    return null;
  }

  if (showProfilePopup) {
    return (
      <ProfileCardPopup
        visible={visible}
        profile={popupProfile}
        loading={publicProfileLoading && !popupProfile}
        errorMsg={publicProfileError}
        busy={connectionBusy}
        onClose={onClose}
        onRetry={() => {
          loadPublicProfile();
          refetch();
        }}
        onAction={handleConnectionAction}
      />
    );
  }

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="88%" maxHeight="90%">
      <View style={{ flex: 1 }}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 40 }}
        >
          {isLoading ? (
            <View style={{ padding: 16 }}>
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
                  marginBottom: 12,
                  backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : '#F3F6FC',
                  borderWidth: 1,
                  borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : '#DCE3F0',
                }}
                delayPressIn={0}
              >
                <AppIcon name="ChevronLeft" size={20} color={isDark ? '#FFFFFF' : '#0F172A'} />
              </TouchableOpacity>
              <GroupsLoadingBlock variant="profile" />
            </View>
          ) : isError ? (
            <View style={{ padding: 16 }}>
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
                  marginBottom: 12,
                  backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : '#F3F6FC',
                  borderWidth: 1,
                  borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : '#DCE3F0',
                }}
                delayPressIn={0}
              >
                <AppIcon name="ChevronLeft" size={20} color={isDark ? '#FFFFFF' : '#0F172A'} />
              </TouchableOpacity>
              <GroupsErrorState
                message={error?.message || 'Unable to load friend details.'}
                onRetry={() => refetch()}
              />
            </View>
          ) : friend?.user ? (
            <>
              {/* Profile hero: centred photo, three numbers, one main action + message */}
              <FriendHero
                friend={friend}
                expenseCount={expenses.length}
                onBack={onClose}
                onRemind={handleSendReminder}
                onAddToGroup={() => setAddToGroupOpen(true)}
                onSplit={() => onAddDirectExpense({ userId: friend.user.id, displayName: friend.user.displayName })}
                onSettleUp={(amountMinor, currency) => onSettleUp({ toUserId: friend.user.id, amountMinor, currency })}
                onMessage={onOpenChat ? () => onOpenChat(friend.user.id) : undefined}
                onAddFriend={async () => {
                  try {
                    await socialApi.sendConnectionRequest(friend.user.id);
                    toast.success(`Friend request sent to ${friend.user.displayName}.`, 'Request Sent');
                    refetch();
                  } catch (err: any) {
                    const { title, message } = describeApiError(err, 'send friend request');
                    toast.error(message, title);
                  }
                }}
              />

              {/* Month-wise Shared Groups */}
              <View style={{ paddingHorizontal: 18, gap: 14 }}>
                {monthWiseGroups.length === 0 ? null : (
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
                            delayPressIn={0}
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
                        delayPressIn={0}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: 15, fontWeight: '700', color: c.textPrimary }}>
                            {exp.title}
                          </Text>
                          {paidForLabel(exp, me?.id) ? (
                            <Text style={{ fontSize: 12, fontWeight: '600', color: c.textSecondary }}>
                              {paidForLabel(exp, me?.id)}
                            </Text>
                          ) : null}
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
                        delayPressIn={0}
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
      <BottomSheetModal visible={addToGroupOpen} onClose={() => setAddToGroupOpen(false)} maxHeight="70%" avoidKeyboard={false}>
        <View testID="friend-add-to-group-sheet" style={{ paddingHorizontal: 18, paddingTop: 6, paddingBottom: 24, gap: 12 }}>
          <View>
            <Text style={{ color: c.textPrimary, fontSize: 20, fontWeight: '800' }}>Add to a group</Text>
            <Text style={{ color: c.textSecondary, fontSize: 14.5, marginTop: 4 }}>
              {friend ? `Pick a group for ${friend.user.displayName}.` : 'Pick a group.'}
            </Text>
          </View>
          {addableGroups.length ? (
            <ScrollView style={{ maxHeight: 360 }} contentContainerStyle={{ gap: 8 }}>
              {addableGroups.map((g) => (
                <TouchableOpacity
                  key={g.id}
                  testID={`friend-add-to-group-${g.id}`}
                  disabled={Boolean(addingGroupId)}
                  onPress={() => void addFriendToGroup(g.id, g.name)}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityLabel={`Add to ${g.name}`}
                  style={{
                    minHeight: 60,
                    paddingHorizontal: 12,
                    borderRadius: 16,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                    backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#FFFFFF',
                    borderWidth: 1,
                    borderColor: isDark ? 'rgba(255,255,255,0.10)' : '#E2E8F0',
                    opacity: addingGroupId && addingGroupId !== g.id ? 0.5 : 1,
                  }}
                >
                  <Avatar name={g.name} avatarUrl={g.imageUrl} size={40} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ color: c.textPrimary, fontSize: 16, fontWeight: '700' }} numberOfLines={1}>{g.name}</Text>
                    <Text style={{ color: c.textMuted, fontSize: 13, marginTop: 2 }}>
                      {g.memberCount} {g.memberCount === 1 ? 'member' : 'members'}
                    </Text>
                  </View>
                  {addingGroupId === g.id ? (
                    <ActivityIndicator color={c.accent} />
                  ) : (
                    <AppIcon name="Plus" size={18} color={isDark ? '#F9AB55' : '#084887'} strokeWidth={2.4} />
                  )}
                </TouchableOpacity>
              ))}
            </ScrollView>
          ) : (
            <View style={{ paddingVertical: 24, alignItems: 'center', gap: 8 }}>
              <AppIcon name="Users" size={28} color={c.textMuted} />
              <Text style={{ color: c.textSecondary, fontSize: 15, textAlign: 'center' }}>
                {friend ? `${friend.user.displayName} is already in all your groups.` : 'No groups to add to.'}
              </Text>
            </View>
          )}
        </View>
      </BottomSheetModal>
      {requests.sheet}
    </BottomSheetModal>
  );
};
