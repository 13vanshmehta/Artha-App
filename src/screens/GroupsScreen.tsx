import React, { useState, useCallback, useRef, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  NativeSyntheticEvent,
  NativeScrollEvent,
  BackHandler,
  Image,
  Platform,
} from 'react-native';
import { AppIcon } from '../components/icons/AppIcon';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { Palette } from '../theme/colors';
import { formatPaise } from '../utils/money';
import { getCurrencySymbol } from '../utils/splitCalculator';
import {
  GroupDetailView,
  GroupSummaryView,
  SettlementView,
  SharedExpenseView,
} from '../api/groupsTypes';
import { BottomSheetModal } from '../components/common/BottomSheetModal';
import {
  invalidateAllGroupsFinancialViews,
  prefetchGroupDetail,
  useConnectionRequests,
  useGroupsList,
  useInvitations,
  useOverallBalances,
  usePeopleBalances,
} from '../hooks/useGroupsQueries';
import {
  Avatar,
  BalanceSummaryText,
  GroupCategoryBadge,
  GROUP_CATEGORY_META,
  GroupsEmptyState,
  GroupsErrorState,
  GroupsSkeletonList,
} from '../components/groups/GroupsSharedUI';
import {
  ConnectionRequestsModal,
  DiscoverPeopleModal,
  FriendsAndConnectionsModal,
  PrivacyAndSocialSettingsModal,
  QrScannerModal,
} from '../components/groups/SocialScreens';
import {
  AddMembersModal,
  ArchivedGroupsModal,
  CreateGroupModal,
  EditGroupModal,
  GroupMembersModal,
  GroupSettingsModal,
  InvitationsModal,
} from '../components/groups/GroupManagementModals';
import { SharedExpenseModal } from '../components/groups/SharedExpenseModal';
import { ExpenseDetailModal } from '../components/groups/ExpenseDetailModal';
import {
  GroupBalancesModal,
  OverallBalancesModal,
  SettlementDetailModal,
  SettleUpModal,
  SettleUpPrefill,
} from '../components/groups/BalancesAndSettleModals';
import { FriendDetailModal } from '../components/groups/FriendDetailModal';
import { PeopleBalancesSection } from '../components/groups/PeopleBalances';
import {
  GroupInsightsModal,
  GroupsActivityModal,
} from '../components/groups/ActivityAndInsightsModals';
import { GroupDetailModal } from '../components/groups/GroupDetailView';
import { socialApi } from '../api/social';
import { groupsApi } from '../api/groups';
import { toast } from '../context/ToastContext';
import { alert } from '../context/AlertContext';
import { describeApiError } from '../utils/apiErrors';

export interface GroupsDeepLinkRequest {
  key: number;
  kind: 'group' | 'userProfile' | 'groupInvite' | 'sharedExpense' | 'invitations' | 'friendRequests';
  id: string;
}

interface GroupsScreenProps {
  onScrollingChange?: (isScrolling: boolean) => void;
  onHorizontalScrollLock?: (locked: boolean) => void;
  deepLinkRequest?: GroupsDeepLinkRequest | null;
}

interface GroupCardItemProps {
  grp: GroupSummaryView;
  c: Palette;
  isDark: boolean;
  cardStyle: any;
  onPress: (groupId: string) => void;
  onLongPress: (grp: GroupSummaryView) => void;
}

const GroupCardItem: React.FC<GroupCardItemProps> = React.memo(
  ({ grp, c, isDark, cardStyle, onPress, onLongPress }) => (
    <TouchableOpacity
      onPressIn={() => prefetchGroupDetail(grp.id)}
      onPress={() => onPress(grp.id)}
      onLongPress={() => onLongPress(grp)}
      delayLongPress={320}
      activeOpacity={0.88}
      style={cardStyle}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
        {grp.imageUrl ? (
          <Image
            source={{ uri: grp.imageUrl }}
            style={{ width: 42, height: 42, borderRadius: 12 }}
            resizeMode="cover"
          />
        ) : (
          <View
            style={{
              width: 42,
              height: 42,
              borderRadius: 12,
              backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
              borderWidth: 1,
              borderColor: c.border,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <AppIcon
              name={GROUP_CATEGORY_META[grp.category]?.icon ?? 'Users'}
              size={18}
              color={c.accent}
            />
          </View>
        )}
        <View style={{ flex: 1, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text
              style={{ fontSize: 16, fontWeight: '700', color: c.textPrimary, flexShrink: 1 }}
              numberOfLines={1}
            >
              {grp.name}
            </Text>
            <GroupCategoryBadge category={grp.category} />
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ flexDirection: 'row' }}>
              {grp.membersPreview.slice(0, 4).map((m, idx) => (
                <View
                  key={m.id}
                  style={{
                    marginLeft: idx === 0 ? 0 : -8,
                    borderRadius: 14,
                    borderWidth: 2,
                    borderColor: isDark ? c.midnightCard : c.surface,
                  }}
                >
                  <Avatar
                    name={m.displayName}
                    avatarUrl={m.avatarUrl}
                    isGuest={m.isGuest}
                    size={22}
                  />
                </View>
              ))}
            </View>
            <Text style={{ fontSize: 12, color: c.textMuted }}>
              {grp.memberCount} {grp.memberCount === 1 ? 'member' : 'members'}
            </Text>
          </View>
        </View>
      </View>

      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        <BalanceSummaryText
          amountMinor={grp.myNetBalanceMinor}
          currency={grp.currency}
          direction={grp.balanceDirection}
        />
        {grp.hasOtherCurrencyBalances ? (
          <Text style={{ fontSize: 11, color: c.textMuted }}>
            +{' '}
            {(grp.balancesByCurrency ?? [])
              .filter((b) => b.currency !== grp.currency && b.netMinor !== '0')
              .map((b) => b.currency)
              .join(', ')}{' '}
            balance
          </Text>
        ) : null}
      </View>
    </TouchableOpacity>
  ),
);

export const GroupsScreen: React.FC<GroupsScreenProps> = React.memo(({
  onScrollingChange,
  onHorizontalScrollLock,
  deepLinkRequest,
}) => {
  const { isDark, colors: c } = useTheme();
  const { user } = useAuth();
  const styles = useMemo(() => createStyles(c, isDark), [c, isDark]);

  // Real backend queries
  const {
    data: groupsData,
    isLoading: groupsLoading,
    isError: groupsError,
    error: groupsErrObj,
    refetch: refetchGroups,
  } = useGroupsList(false);
  const { data: overallData, refetch: refetchOverall } = useOverallBalances();
  const { data: peopleData, refetch: refetchPeople } = usePeopleBalances();
  const { data: requestsData, refetch: refetchRequests } = useConnectionRequests();
  const { data: invitesData, refetch: refetchInvites } = useInvitations();

  const [refreshing, setRefreshing] = useState(false);

  // Navigation / Modal stack state
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [actionMenuGroup, setActionMenuGroup] = useState<GroupSummaryView | null>(null);
  const [groupActionBusy, setGroupActionBusy] = useState(false);
  const [editingGroup, setEditingGroup] = useState<GroupDetailView | null>(null);
  const [settingsGroup, setSettingsGroup] = useState<GroupDetailView | null>(null);
  const [membersGroup, setMembersGroup] = useState<GroupDetailView | null>(null);
  const [addMembersGroupId, setAddMembersGroupId] = useState<string | null>(null);
  const [balancesGroup, setBalancesGroup] = useState<GroupDetailView | null>(null);
  const [insightsGroup, setInsightsGroup] = useState<GroupDetailView | null>(null);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [invitationsOpen, setInvitationsOpen] = useState(false);

  // Social modals
  const [friendsOpen, setFriendsOpen] = useState(false);
  const [discoverOpen, setDiscoverOpen] = useState(false);
  const [qrScannerOpen, setQrScannerOpen] = useState(false);
  const [requestsOpen, setRequestsOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [friendDetailUserId, setFriendDetailUserId] = useState<string | null>(null);

  // Expense & Settlement modals
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [expenseDefaultGroup, setExpenseDefaultGroup] = useState<GroupDetailView | null>(null);
  const [expenseDefaultFriend, setExpenseDefaultFriend] = useState<{
    userId: string;
    displayName: string;
  } | null>(null);
  const [editingExpense, setEditingExpense] = useState<SharedExpenseView | null>(null);
  const [isDuplicateExpense, setIsDuplicateExpense] = useState(false);
  const [detailExpenseId, setDetailExpenseId] = useState<string | null>(null);

  const [overallBalancesOpen, setOverallBalancesOpen] = useState(false);
  const [settleModalOpen, setSettleModalOpen] = useState(false);
  const [settlePrefill, setSettlePrefill] = useState<SettleUpPrefill | null>(null);
  const [detailSettlement, setDetailSettlement] = useState<SettlementView | null>(null);
  const [activityOpen, setActivityOpen] = useState(false);

  /**
   * Invite links never join silently: show who invited you, the group and any
   * guest balances you would take over, then join only after you confirm.
   */
  const handleInviteLink = useCallback(async (token: string) => {
    try {
      const preview = await groupsApi.previewInviteToken(token);
      if (preview.group && preview.alreadyMember) {
        toast.info(`You're already in "${preview.group.name}".`, 'Already a member');
        setSelectedGroupId(preview.group.id);
        return;
      }
      if (preview.state !== 'VALID' || !preview.group) {
        const reason: Record<string, string> = {
          EXPIRED: 'This invite link has expired. Ask for a new one.',
          USED_UP: 'This invite link has been used the maximum number of times.',
          NOT_PENDING: 'This invite is no longer active.',
          NOT_FOR_YOU: 'This invite was sent to someone else.',
        };
        toast.error(reason[preview.state] ?? 'This invite link is not valid.', 'Invite unavailable');
        return;
      }
      const g = preview.group;
      const lines = [
        `${preview.inviterName ?? 'Someone'} invited you to "${g.name}" (${g.memberCount} ${
          g.memberCount === 1 ? 'member' : 'members'
        }, ${g.currency}).`,
      ];
      if (preview.claimsGuest) {
        const owed = preview.claimsGuest.balances
          .filter((b) => b.netMinor !== '0')
          .map((b) => {
            const n = BigInt(b.netMinor);
            const amt = formatPaise((n < 0n ? -n : n).toString(), {
              currencySymbol: getCurrencySymbol(b.currency),
            });
            return n < 0n ? `you owe ${amt}` : `you are owed ${amt}`;
          });
        lines.push(
          `You'll take over the guest "${preview.claimsGuest.displayName}"${
            owed.length ? ` and their balance (${owed.join(', ')})` : ''
          }.`,
        );
      }
      const ok = await alert.confirm({
        title: `Join ${g.name}?`,
        message: lines.join('\n\n'),
        confirmText: 'Join group',
        cancelText: 'Not now',
      });
      if (!ok) return;
      const { groupId } = await groupsApi.redeemInviteToken(token);
      invalidateAllGroupsFinancialViews(groupId);
      toast.success(`Joined "${g.name}"!`, 'Welcome');
      setSelectedGroupId(groupId);
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'open group invite');
      toast.error(message, title);
    }
  }, []);

  // Handle incoming deep links
  useEffect(() => {
    if (!deepLinkRequest) return;
    if (deepLinkRequest.kind === 'group') {
      setSelectedGroupId(deepLinkRequest.id);
    } else if (deepLinkRequest.kind === 'sharedExpense') {
      setDetailExpenseId(deepLinkRequest.id);
    } else if (deepLinkRequest.kind === 'userProfile') {
      socialApi
        .getUserByUsername(deepLinkRequest.id)
        .then((u) => setFriendDetailUserId(u.id))
        .catch(() => {});
    } else if (deepLinkRequest.kind === 'groupInvite') {
      handleInviteLink(deepLinkRequest.id);
    } else if (deepLinkRequest.kind === 'invitations') {
      setInvitationsOpen(true);
    } else if (deepLinkRequest.kind === 'friendRequests') {
      setRequestsOpen(true);
    }
  }, [deepLinkRequest, handleInviteLink]);

  // Android BackHandler support for top-most nested modal
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (detailSettlement) { setDetailSettlement(null); return true; }
      if (settleModalOpen) { setSettleModalOpen(false); return true; }
      if (expenseModalOpen) { setExpenseModalOpen(false); return true; }
      if (detailExpenseId) { setDetailExpenseId(null); return true; }
      if (addMembersGroupId) { setAddMembersGroupId(null); return true; }
      if (membersGroup) { setMembersGroup(null); return true; }
      if (settingsGroup) { setSettingsGroup(null); return true; }
      if (editingGroup) { setEditingGroup(null); return true; }
      if (balancesGroup) { setBalancesGroup(null); return true; }
      if (insightsGroup) { setInsightsGroup(null); return true; }
      if (friendDetailUserId) { setFriendDetailUserId(null); return true; }
      if (privacyOpen) { setPrivacyOpen(false); return true; }
      if (requestsOpen) { setRequestsOpen(false); return true; }
      if (qrScannerOpen) { setQrScannerOpen(false); return true; }
      if (discoverOpen) { setDiscoverOpen(false); return true; }
      if (friendsOpen) { setFriendsOpen(false); return true; }
      if (invitationsOpen) { setInvitationsOpen(false); return true; }
      if (archivedOpen) { setArchivedOpen(false); return true; }
      if (overallBalancesOpen) { setOverallBalancesOpen(false); return true; }
      if (activityOpen) { setActivityOpen(false); return true; }
      if (createGroupOpen) { setCreateGroupOpen(false); return true; }
      if (selectedGroupId) { setSelectedGroupId(null); return true; }
      return false;
    });
    return () => sub.remove();
  }, [
    detailSettlement,
    settleModalOpen,
    expenseModalOpen,
    detailExpenseId,
    addMembersGroupId,
    membersGroup,
    settingsGroup,
    editingGroup,
    balancesGroup,
    insightsGroup,
    friendDetailUserId,
    privacyOpen,
    requestsOpen,
    qrScannerOpen,
    discoverOpen,
    friendsOpen,
    invitationsOpen,
    archivedOpen,
    overallBalancesOpen,
    activityOpen,
    createGroupOpen,
    selectedGroupId,
  ]);

  // Scroll-hide bottom nav behavior matching other tabs
  const scrollIdleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastOffsetY = useRef(0);

  const showBottomNav = useCallback(() => {
    if (scrollIdleTimer.current) clearTimeout(scrollIdleTimer.current);
    onScrollingChange?.(false);
  }, [onScrollingChange]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    showBottomNav();
    await Promise.all([
      refetchGroups(),
      refetchOverall(),
      refetchPeople(),
      refetchRequests(),
      refetchInvites(),
    ]);
    setRefreshing(false);
  }, [
    showBottomNav,
    refetchGroups,
    refetchOverall,
    refetchPeople,
    refetchRequests,
    refetchInvites,
  ]);

  const handleScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset } = event.nativeEvent;
    const currentY = contentOffset.y;
    const diff = currentY - lastOffsetY.current;
    if (currentY <= 20) {
      showBottomNav();
      lastOffsetY.current = currentY;
      return;
    }
    if (diff < -6) {
      showBottomNav();
    } else if (diff > 8 && currentY > 50) {
      onScrollingChange?.(true);
      if (scrollIdleTimer.current) clearTimeout(scrollIdleTimer.current);
      scrollIdleTimer.current = setTimeout(() => onScrollingChange?.(false), 350);
    }
    lastOffsetY.current = currentY;
  };

  const groups = groupsData?.groups ?? [];
  const overall = overallData ?? groupsData?.overallSummary;
  // Per-person totals: "you need to pay" is what you owe people after netting
  // each person's groups and direct balance, matching the People list.
  const currencySummaries =
    peopleData && (peopleData.totalsByCurrency.length > 0 || (overall?.byCurrency ?? []).length === 0)
      ? peopleData.totalsByCurrency
      : (overall?.byCurrency ?? []);
  const pendingRequestsCount = requestsData?.incoming?.length ?? 0;
  const pendingInvitesCount = invitesData?.incoming?.length ?? 0;

  const handleSelectGroup = useCallback((groupId: string) => {
    setSelectedGroupId(groupId);
  }, []);

  const handleLongPressGroup = useCallback((grp: GroupSummaryView) => {
    setActionMenuGroup(grp);
  }, []);

  const handleCloseGroupDetail = useCallback(() => {
    setSelectedGroupId(null);
  }, []);

  const handleOpenFriend = useCallback((id: string) => {
    setFriendDetailUserId(id);
  }, []);

  const openAddExpense = (
    group?: GroupDetailView | null,
    friend?: { userId: string; displayName: string } | null,
  ) => {
    setEditingExpense(null);
    setIsDuplicateExpense(false);
    setExpenseDefaultGroup(group ?? null);
    setExpenseDefaultFriend(friend ?? null);
    setExpenseModalOpen(true);
  };

  const openSettleUp = (prefill?: SettleUpPrefill | null) => {
    setSettlePrefill(prefill ?? null);
    setSettleModalOpen(true);
  };

  return (
    <View style={styles.screen}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        onScroll={handleScroll}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
        removeClippedSubviews={true}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            colors={[isDark ? '#FFFFFF' : '#C026D3', c.accent]}
            tintColor={isDark ? '#FFFFFF' : '#C026D3'}
            progressBackgroundColor={isDark ? '#18181B' : '#FFFFFF'}
          />
        }
      >
        {/* 1. Header */}
        <View style={styles.header}>
          <View>
            <Text style={styles.headerCaption}>COLLABORATIVE</Text>
            <Text style={styles.headerTitle}>Groups</Text>
          </View>
          <TouchableOpacity
            style={styles.newGroupBtn}
            activeOpacity={0.85}
            onPress={() => setCreateGroupOpen(true)}
          >
            <AppIcon name="Plus" size={16} color={isDark ? '#E879F9' : '#86198F'} />
            <Text style={styles.newGroupBtnText}>New Group</Text>
          </TouchableOpacity>
        </View>

        {/* 2. Overall Balance Hero Card */}
        <TouchableOpacity
          activeOpacity={0.9}
          onPress={() => setOverallBalancesOpen(true)}
          style={styles.heroCard}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={styles.heroLabel}>Overall Balance</Text>
            <TouchableOpacity
              onPress={() => setOverallBalancesOpen(true)}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel="View all balances"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 3,
                backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : '#FFFFFF',
                borderWidth: 1,
                borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : '#DCE3F0',
                paddingHorizontal: 11,
                paddingVertical: 5,
                borderRadius: 999,
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: '600', color: isDark ? '#FFFFFF' : '#0F172A' }}>
                View all
              </Text>
              <AppIcon
                name="ChevronRight"
                size={13}
                color={isDark ? 'rgba(255, 255, 255, 0.8)' : '#475569'}
              />
            </TouchableOpacity>
          </View>

          {currencySummaries.length === 0 ? (
            <View style={{ marginTop: 8 }}>
              <Text style={styles.heroAmount}>{formatPaise('0', { currencySymbol: '₹' })}</Text>
              <Text style={styles.heroSubtext}>You are all settled up across groups & friends</Text>
            </View>
          ) : (
            (() => {
              const cur =
                currencySummaries.find((x) => x.currency === 'INR') ?? currencySummaries[0];
              const otherCurrenciesCount = currencySummaries.filter(
                (x) => x.currency !== cur.currency,
              ).length;
              const sym = getCurrencySymbol(cur.currency);
              const isZero = cur.netMinor === '0';
              const isNegative = cur.netMinor.startsWith('-');
              const statusLabel = isZero
                ? 'All settled up'
                : isNegative
                  ? 'Overall, you need to pay'
                  : "Overall, you'll get back";
              return (
                <View style={{ gap: 12, marginTop: 10 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <Text style={styles.heroAmount}>
                      {formatPaise(cur.netMinor.replace(/^-/, ''), { currencySymbol: sym })}
                    </Text>
                    <View
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 4,
                        borderRadius: 999,
                        backgroundColor: isZero
                          ? isDark
                            ? 'rgba(255, 255, 255, 0.08)'
                            : '#E2E8F0'
                          : isNegative
                            ? isDark
                              ? 'rgba(244, 63, 94, 0.16)'
                              : '#FEE2E2'
                            : isDark
                              ? 'rgba(34, 197, 94, 0.16)'
                              : '#DCFCE7',
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 11.5,
                          fontWeight: '700',
                          color: isZero
                            ? isDark
                              ? 'rgba(255, 255, 255, 0.7)'
                              : '#475569'
                            : isNegative
                              ? isDark
                                ? '#FB7185'
                                : '#BE123C'
                              : isDark
                                ? '#4ADE80'
                                : '#15803D',
                        }}
                      >
                        {statusLabel}
                      </Text>
                    </View>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <View
                      style={{
                        flex: 1,
                        backgroundColor: isDark ? '#000000' : '#E8F7F0',
                        borderWidth: 1,
                        borderColor: isDark ? 'rgba(52, 211, 153, 0.25)' : '#C8EBDC',
                        borderRadius: 16,
                        paddingHorizontal: 13,
                        paddingVertical: 10,
                        gap: 2,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: '600',
                          color: isDark ? 'rgba(167, 243, 208, 0.75)' : '#065F46',
                        }}
                      >
                        You'll get back
                      </Text>
                      <Text
                        style={{
                          fontSize: 16,
                          fontWeight: '800',
                          color: isDark ? '#4ADE80' : '#059669',
                        }}
                      >
                        {formatPaise(cur.youAreOwedMinor, { currencySymbol: sym })}
                      </Text>
                    </View>
                    <View
                      style={{
                        flex: 1,
                        backgroundColor: isDark ? '#000000' : '#FEF2F2',
                        borderWidth: 1,
                        borderColor: isDark ? 'rgba(251, 113, 133, 0.25)' : '#FECACA',
                        borderRadius: 16,
                        paddingHorizontal: 13,
                        paddingVertical: 10,
                        gap: 2,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: '600',
                          color: isDark ? 'rgba(253, 164, 175, 0.75)' : '#9F1239',
                        }}
                      >
                        You need to pay
                      </Text>
                      <Text
                        style={{
                          fontSize: 16,
                          fontWeight: '800',
                          color: isDark ? '#FB7185' : '#E11D48',
                        }}
                      >
                        {formatPaise(cur.youOweMinor, { currencySymbol: sym })}
                      </Text>
                    </View>
                  </View>
                  {otherCurrenciesCount > 0 ? (
                    <Text
                      style={{
                        fontSize: 11,
                        color: isDark ? 'rgba(255, 255, 255, 0.55)' : '#64748B',
                      }}
                    >
                      +{otherCurrenciesCount} other {otherCurrenciesCount === 1 ? 'currency' : 'currencies'} in View all
                    </Text>
                  ) : null}
                </View>
              );
            })()
          )}
        </TouchableOpacity>

        {/* 3. Quick Actions Row */}
        <ScrollView
          horizontal
          nestedScrollEnabled={true}
          directionalLockEnabled={true}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 10, paddingVertical: 2 }}
          onTouchStart={() => onHorizontalScrollLock?.(true)}
          onTouchEnd={() => onHorizontalScrollLock?.(false)}
          onTouchCancel={() => onHorizontalScrollLock?.(false)}
          onScrollBeginDrag={() => onHorizontalScrollLock?.(true)}
          onScrollEndDrag={() => onHorizontalScrollLock?.(false)}
          onMomentumScrollEnd={() => onHorizontalScrollLock?.(false)}
        >
          {[
            {
              label: 'Friends',
              icon: 'Users' as const,
              badge: pendingRequestsCount > 0 ? pendingRequestsCount : undefined,
              onPress: () => setFriendsOpen(true),
            },
            {
              label: 'Split Expense',
              icon: 'Plus' as const,
              onPress: () => openAddExpense(),
            },
            {
              label: 'Archived',
              icon: 'Archive' as const,
              onPress: () => setArchivedOpen(true),
            },
          ].map((act) => (
            <TouchableOpacity
              key={act.label}
              onPress={act.onPress}
              activeOpacity={0.85}
              style={styles.quickActionChip}
            >
              <AppIcon name={act.icon} size={15} color={c.accent} />
              <Text style={styles.quickActionText}>{act.label}</Text>
              {act.badge ? (
                <View
                  style={{
                    minWidth: 19,
                    height: 19,
                    borderRadius: 9.5,
                    backgroundColor: '#EF4444',
                    alignItems: 'center',
                    justifyContent: 'center',
                    paddingHorizontal: 5,
                  }}
                >
                  <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#FFFFFF' }}>
                    {act.badge > 99 ? '99+' : act.badge}
                  </Text>
                </View>
              ) : null}
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* 4. Pending Group Invitations Banner */}
        {pendingInvitesCount > 0 ? (
          <TouchableOpacity
            onPress={() => setInvitationsOpen(true)}
            style={styles.bannerCard}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <AppIcon name="Mail" size={18} color={c.accent} />
              <Text style={{ fontSize: 14, fontWeight: '700', color: c.textPrimary }}>
                {pendingInvitesCount} pending group{' '}
                {pendingInvitesCount === 1 ? 'invitation' : 'invitations'}
              </Text>
            </View>
            <AppIcon name="ChevronRight" size={18} color={c.textMuted} />
          </TouchableOpacity>
        ) : null}

        {/* 5. People: one net balance per person across all groups */}
        <PeopleBalancesSection
          onOpenFriend={handleOpenFriend}
          onHorizontalScrollLock={onHorizontalScrollLock}
        />

        {/* 6. Active Groups List */}
        <View style={{ gap: 10 }}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Your Groups</Text>
            <Text style={{ fontSize: 12, color: c.textMuted }}>{groups.length} active</Text>
          </View>

          {groupsLoading && groups.length === 0 ? (
            <GroupsSkeletonList count={3} />
          ) : groupsError ? (
            <GroupsErrorState
              message={groupsErrObj?.message || 'Could not load groups.'}
              onRetry={() => refetchGroups()}
            />
          ) : groups.length === 0 ? (
            <GroupsEmptyState
              icon="Users"
              title="No expense groups yet"
              description="Create a group for trips, flatmates, couples, or events to split expenses effortlessly."
              actionLabel="Create Your First Group"
              onAction={() => setCreateGroupOpen(true)}
            />
          ) : (
            groups.map((grp) => (
              <GroupCardItem
                key={grp.id}
                grp={grp}
                c={c}
                isDark={isDark}
                cardStyle={styles.groupCard}
                onPress={handleSelectGroup}
                onLongPress={handleLongPressGroup}
              />
            ))
          )}
        </View>
      </ScrollView>

      {/* ==================== NESTED NAVIGATION MODALS (Lazy-Mounted) ==================== */}

      {/* Keep GroupDetailModal mounted so BottomSheetModal plays its closing animation smoothly */}
      <GroupDetailModal
        visible={
          Boolean(selectedGroupId) &&
          !expenseModalOpen &&
          !detailExpenseId &&
          !settingsGroup &&
          !editingGroup &&
          !membersGroup &&
          !addMembersGroupId &&
          !balancesGroup &&
          !insightsGroup &&
          !settleModalOpen
        }
        groupId={selectedGroupId}
        onClose={handleCloseGroupDetail}
        onAddExpense={(grp) => openAddExpense(grp, null)}
        onOpenExpense={(expId) => setDetailExpenseId(expId)}
        onOpenBalances={(grp) => setBalancesGroup(grp)}
        onSettleUp={(prefill) => openSettleUp(prefill)}
        onOpenMembers={(grp) => setMembersGroup(grp)}
        onOpenSettings={(grp) => setSettingsGroup(grp)}
        onOpenInsights={(grp) => setInsightsGroup(grp)}
      />

      {createGroupOpen ? (
        <CreateGroupModal
          visible={true}
          onClose={() => setCreateGroupOpen(false)}
          onCreated={(grp) => setSelectedGroupId(grp.id)}
        />
      ) : null}

      {editingGroup ? (
        <EditGroupModal
          visible={true}
          group={editingGroup}
          onClose={() => setEditingGroup(null)}
        />
      ) : null}

      {settingsGroup ? (
        <GroupSettingsModal
          visible={true}
          group={settingsGroup}
          onClose={() => setSettingsGroup(null)}
          onEditGroup={() => setEditingGroup(settingsGroup)}
          onOpenMembers={() => setMembersGroup(settingsGroup)}
          onGroupExited={() => setSelectedGroupId(null)}
        />
      ) : null}

      {membersGroup ? (
        <GroupMembersModal
          visible={true}
          group={membersGroup}
          currentUserId={user?.id ?? ''}
          onClose={() => setMembersGroup(null)}
          onOpenAddMembers={() => {
            if (membersGroup) setAddMembersGroupId(membersGroup.id);
          }}
        />
      ) : null}

      {addMembersGroupId ? (
        <AddMembersModal
          visible={true}
          groupId={addMembersGroupId}
          existingUserIds={
            membersGroup?.members.map((m) => m.userId).filter((x): x is string => Boolean(x)) ?? []
          }
          onClose={() => setAddMembersGroupId(null)}
        />
      ) : null}

      {invitationsOpen ? (
        <InvitationsModal
          visible={true}
          onClose={() => setInvitationsOpen(false)}
          onAcceptedGroup={(gid) => setSelectedGroupId(gid)}
        />
      ) : null}

      {archivedOpen ? (
        <ArchivedGroupsModal
          visible={true}
          onClose={() => setArchivedOpen(false)}
          onSelectGroup={(gid) => setSelectedGroupId(gid)}
        />
      ) : null}

      {friendsOpen ? (
        <FriendsAndConnectionsModal
          visible={!friendDetailUserId && !discoverOpen && !qrScannerOpen && !requestsOpen}
          onClose={() => setFriendsOpen(false)}
          onOpenDiscover={() => {
            if (Platform.OS === 'ios') {
              setFriendsOpen(false);
              setTimeout(() => setDiscoverOpen(true), 260);
            } else {
              setDiscoverOpen(true);
            }
          }}
          onOpenQrScanner={() => {
            if (Platform.OS === 'ios') {
              setFriendsOpen(false);
              setTimeout(() => setQrScannerOpen(true), 260);
            } else {
              setQrScannerOpen(true);
            }
          }}
          onOpenRequests={() => {
            if (Platform.OS === 'ios') {
              setFriendsOpen(false);
              setTimeout(() => setRequestsOpen(true), 260);
            } else {
              setRequestsOpen(true);
            }
          }}
          onSelectFriend={(uid) => {
            if (Platform.OS === 'ios') {
              setFriendsOpen(false);
              setTimeout(() => setFriendDetailUserId(uid), 260);
            } else {
              setFriendDetailUserId(uid);
            }
          }}
        />
      ) : null}

      {discoverOpen ? (
        <DiscoverPeopleModal
          visible={!friendDetailUserId}
          onClose={() => setDiscoverOpen(false)}
          onOpenUserProfile={(uid) => {
            if (Platform.OS === 'ios') {
              setDiscoverOpen(false);
              setTimeout(() => setFriendDetailUserId(uid), 260);
            } else {
              setFriendDetailUserId(uid);
            }
          }}
        />
      ) : null}

      {qrScannerOpen ? (
        <QrScannerModal
          visible={!friendDetailUserId}
          onClose={() => setQrScannerOpen(false)}
          onOpenUserProfile={(uid) => {
            if (Platform.OS === 'ios') {
              setQrScannerOpen(false);
              setTimeout(() => setFriendDetailUserId(uid), 260);
            } else {
              setFriendDetailUserId(uid);
            }
          }}
        />
      ) : null}

      {requestsOpen ? (
        <ConnectionRequestsModal
          visible={!friendDetailUserId}
          onClose={() => setRequestsOpen(false)}
          onOpenUserProfile={(uid) => {
            if (Platform.OS === 'ios') {
              setRequestsOpen(false);
              setTimeout(() => setFriendDetailUserId(uid), 260);
            } else {
              setFriendDetailUserId(uid);
            }
          }}
        />
      ) : null}

      {privacyOpen ? (
        <PrivacyAndSocialSettingsModal
          visible={true}
          onClose={() => setPrivacyOpen(false)}
        />
      ) : null}

      {friendDetailUserId ? (
        <FriendDetailModal
          visible={
            !expenseModalOpen &&
            !settleModalOpen &&
            !detailExpenseId &&
            !detailSettlement &&
            !selectedGroupId
          }
          userId={friendDetailUserId}
          onClose={() => setFriendDetailUserId(null)}
          onAddDirectExpense={(friend) => openAddExpense(null, friend)}
          onSettleUp={(prefill) => openSettleUp(prefill)}
          onOpenExpense={(expId) => setDetailExpenseId(expId)}
          onOpenGroup={(gid) => setSelectedGroupId(gid)}
          onOpenSettlement={(st) => setDetailSettlement(st)}
          onOpenProfile={() => {}}
        />
      ) : null}

      {expenseModalOpen ? (
        <SharedExpenseModal
          visible={true}
          onClose={() => setExpenseModalOpen(false)}
          defaultGroup={expenseDefaultGroup}
          defaultDirectFriend={expenseDefaultFriend}
          editingExpense={editingExpense}
          isDuplicate={isDuplicateExpense}
        />
      ) : null}

      {detailExpenseId ? (
        <ExpenseDetailModal
          visible={true}
          expenseId={detailExpenseId}
          onClose={() => setDetailExpenseId(null)}
          onEdit={(exp) => {
            setEditingExpense(exp);
            setIsDuplicateExpense(false);
            setExpenseModalOpen(true);
          }}
          onDuplicate={(exp) => {
            setEditingExpense(exp);
            setIsDuplicateExpense(true);
            setExpenseModalOpen(true);
          }}
        />
      ) : null}

      {overallBalancesOpen ? (
        <OverallBalancesModal
          visible={true}
          onClose={() => setOverallBalancesOpen(false)}
          onSelectFriend={(uid) => setFriendDetailUserId(uid)}
          onSettleUp={(prefill) =>
            openSettleUp({
              toUserId: prefill?.friendUserId,
              amountMinor: prefill?.amountMinor,
              currency: prefill?.currency,
            })
          }
        />
      ) : null}

      {balancesGroup ? (
        <GroupBalancesModal
          visible={true}
          group={balancesGroup}
          onClose={() => setBalancesGroup(null)}
          onSettleDebt={(params) =>
            openSettleUp({
              groupId: balancesGroup?.id,
              ...params,
            })
          }
        />
      ) : null}

      {settleModalOpen ? (
        <SettleUpModal
          visible={true}
          onClose={() => setSettleModalOpen(false)}
          prefill={settlePrefill}
        />
      ) : null}

      {detailSettlement ? (
        <SettlementDetailModal
          visible={true}
          settlement={detailSettlement}
          onClose={() => setDetailSettlement(null)}
        />
      ) : null}

      {activityOpen ? (
        <GroupsActivityModal
          visible={true}
          onClose={() => setActivityOpen(false)}
          onOpenGroup={(gid) => setSelectedGroupId(gid)}
          onOpenExpense={(expId) => setDetailExpenseId(expId)}
          onOpenRequests={() => setRequestsOpen(true)}
        />
      ) : null}

      {insightsGroup ? (
        <GroupInsightsModal
          visible={true}
          groupId={insightsGroup.id}
          groupName={insightsGroup.name}
          currency={insightsGroup.currency}
          onClose={() => setInsightsGroup(null)}
        />
      ) : null}

      <BottomSheetModal
        visible={Boolean(actionMenuGroup)}
        onClose={() => {
          if (!groupActionBusy) setActionMenuGroup(null);
        }}
        height="auto"
        maxHeight="55%"
      >
        {actionMenuGroup ? (
          <View style={{ padding: 20, gap: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 6 }}>
              {actionMenuGroup.imageUrl ? (
                <Image
                  source={{ uri: actionMenuGroup.imageUrl }}
                  style={{ width: 42, height: 42, borderRadius: 12 }}
                  resizeMode="cover"
                />
              ) : (
                <View
                  style={{
                    width: 42,
                    height: 42,
                    borderRadius: 12,
                    backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
                    borderWidth: 1,
                    borderColor: c.border,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <AppIcon
                    name={GROUP_CATEGORY_META[actionMenuGroup.category]?.icon ?? 'Users'}
                    size={18}
                    color={c.accent}
                  />
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 16, fontWeight: '800', color: c.textPrimary }} numberOfLines={1}>
                  {actionMenuGroup.name}
                </Text>
                <Text style={{ fontSize: 12, color: c.textMuted }}>
                  {actionMenuGroup.memberCount}{' '}
                  {actionMenuGroup.memberCount === 1 ? 'member' : 'members'}
                </Text>
              </View>
            </View>

            <TouchableOpacity
              disabled={groupActionBusy}
              onPress={async () => {
                const target = actionMenuGroup;
                setGroupActionBusy(true);
                try {
                  if (target.isArchived) {
                    await groupsApi.restoreGroup(target.id);
                    toast.success(`"${target.name}" restored.`, 'Restored');
                  } else {
                    await groupsApi.archiveGroup(target.id);
                    toast.success(`"${target.name}" archived.`, 'Archived');
                  }
                  invalidateAllGroupsFinancialViews(target.id);
                  setActionMenuGroup(null);
                } catch (err: any) {
                  const { title, message } = describeApiError(err, 'update group');
                  toast.error(message, title);
                } finally {
                  setGroupActionBusy(false);
                }
              }}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingVertical: 13,
                paddingHorizontal: 14,
                borderRadius: 12,
                backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
              }}
            >
              <AppIcon name="Archive" size={18} color={c.textPrimary} />
              <Text style={{ fontSize: 15, fontWeight: '600', color: c.textPrimary }}>
                {actionMenuGroup.isArchived ? 'Restore Group' : 'Archive Group'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              disabled={groupActionBusy}
              onPress={async () => {
                const target = actionMenuGroup;
                const ok = await alert.confirm({
                  title: `Leave "${target.name}"?`,
                  message:
                    'You can only leave when your balance in this group is ₹0 and ownership is transferred if you are the Owner.',
                  confirmText: 'Leave Group',
                  cancelText: 'Cancel',
                  type: 'danger',
                });
                if (!ok) return;
                setGroupActionBusy(true);
                try {
                  await groupsApi.leaveGroup(target.id);
                  invalidateAllGroupsFinancialViews(target.id);
                  toast.info(`You left "${target.name}".`, 'Left Group');
                  setActionMenuGroup(null);
                } catch (err: any) {
                  const { title, message } = describeApiError(err, 'leave group');
                  toast.error(message, title);
                } finally {
                  setGroupActionBusy(false);
                }
              }}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingVertical: 13,
                paddingHorizontal: 14,
                borderRadius: 12,
                backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
              }}
            >
              <AppIcon name="LogOut" size={18} color={c.negative} />
              <Text style={{ fontSize: 15, fontWeight: '600', color: c.negative }}>
                Leave Group
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              disabled={groupActionBusy}
              onPress={async () => {
                const target = actionMenuGroup;
                const ok = await alert.confirm({
                  title: `Delete "${target.name}"?`,
                  message: 'Groups can only be deleted when all member balances are settled.',
                  confirmText: 'Delete',
                  cancelText: 'Cancel',
                  type: 'danger',
                });
                if (!ok) return;
                setGroupActionBusy(true);
                try {
                  await groupsApi.deleteGroup(target.id);
                  invalidateAllGroupsFinancialViews(target.id);
                  toast.success(`Deleted "${target.name}".`, 'Deleted');
                  setActionMenuGroup(null);
                } catch (err: any) {
                  const { title, message } = describeApiError(err, 'delete group');
                  toast.error(message, title);
                } finally {
                  setGroupActionBusy(false);
                }
              }}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingVertical: 13,
                paddingHorizontal: 14,
                borderRadius: 12,
                backgroundColor: isDark ? 'rgba(239, 68, 68, 0.12)' : '#FEE2E2',
              }}
            >
              <AppIcon name="Trash2" size={18} color={c.negative} />
              <Text style={{ fontSize: 15, fontWeight: '700', color: c.negative }}>
                Delete Group
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </BottomSheetModal>
    </View>
  );
});

const createStyles = (c: Palette, isDark: boolean) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: isDark ? '#000000' : c.background,
    },
    scrollContent: {
      paddingHorizontal: 16,
      paddingTop: 10,
      paddingBottom: 110,
      gap: 16,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    headerCaption: {
      fontSize: 11,
      fontWeight: '700',
      letterSpacing: 1,
      color: c.textMuted,
    },
    headerTitle: {
      fontSize: 28,
      fontWeight: '800',
      color: c.textPrimary,
    },
    iconBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: isDark ? c.midnightCard : c.surface,
      borderWidth: 1,
      borderColor: c.border,
    },
    badgeDot: {
      position: 'absolute',
      top: -3,
      right: -3,
      minWidth: 18,
      height: 18,
      borderRadius: 9,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 4,
    },
    newGroupBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: isDark ? '#000000' : '#FAE8FF',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(232, 121, 249, 0.35)' : '#F0ABFC',
      paddingHorizontal: 15,
      paddingVertical: 10,
      borderRadius: 999,
      shadowColor: isDark ? '#000000' : '#C026D3',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: isDark ? 0 : 0.12,
      shadowRadius: 10,
      elevation: isDark ? 0 : 2,
    },
    newGroupBtnText: {
      color: isDark ? '#F5D0FE' : '#86198F',
      fontWeight: '700',
      fontSize: 13,
    },
    heroCard: {
      backgroundColor: isDark ? '#000000' : '#F3F6FC',
      borderRadius: 24,
      padding: 20,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.09)' : '#DCE3F0',
      shadowColor: isDark ? '#000000' : '#334155',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: isDark ? 0 : 0.1,
      shadowRadius: 18,
      elevation: isDark ? 0 : 4,
    },
    accentCircleOuter: {
      position: 'absolute',
      top: -30,
      right: -30,
      width: 110,
      height: 110,
      borderRadius: 55,
      backgroundColor: isDark ? 'rgba(245, 138, 7, 0.25)' : c.bluePrimary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    accentCircleInner: {
      width: 70,
      height: 70,
      borderRadius: 35,
      backgroundColor: isDark ? '#000000' : c.navyDeep,
    },
    heroLabel: {
      fontSize: 11.5,
      fontWeight: '700',
      color: isDark ? 'rgba(255, 255, 255, 0.65)' : '#64748B',
      textTransform: 'uppercase',
      letterSpacing: 0.8,
    },
    heroAmount: {
      fontSize: 30,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    heroSubtext: {
      fontSize: 12.5,
      color: isDark ? 'rgba(255, 255, 255, 0.6)' : '#64748B',
      fontWeight: '500',
    },
    quickActionChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 15,
      paddingVertical: 10,
      borderRadius: 999,
      backgroundColor: isDark ? '#000000' : '#F3F6FC',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.09)' : '#DCE3F0',
    },
    quickActionText: {
      fontSize: 13,
      fontWeight: '700',
      color: c.textPrimary,
    },
    bannerCard: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: 14,
      borderRadius: 16,
      backgroundColor: isDark ? c.midnightCard : c.surface,
      borderWidth: 1,
      borderColor: c.accent,
    },
    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    sectionTitle: {
      fontSize: 14,
      fontWeight: '800',
      color: c.textPrimary,
      letterSpacing: 0.2,
    },
    groupCard: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: 16,
      borderRadius: 18,
      backgroundColor: isDark ? c.midnightCard : c.surface,
      borderWidth: 1,
      borderColor: c.border,
      gap: 12,
    },
  });
