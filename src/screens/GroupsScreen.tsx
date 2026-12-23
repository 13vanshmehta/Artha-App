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
import Svg, { Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

/** Minimal, crisp split-bill icon (matches Lucide stroke weight at 14–16px). */
const SplitReceiptIcon: React.FC<{ size?: number; color: string; strokeWidth?: number }> = ({
  size = 15,
  color,
  strokeWidth = 2.05,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    {/* Top receipt half: rounded top, clean zigzag tear along the split */}
    <Path
      d="M5 10.2V5.8C5 4.81 5.81 4 6.8 4H17.2C18.19 4 19 4.81 19 5.8V10.2L16.2 8.7L13.4 10.2L10.6 8.7L7.8 10.2L5 10.2Z"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinejoin="round"
      strokeLinecap="round"
    />
    {/* Bottom receipt half: shifted slightly down & right to read clearly as split */}
    <Path
      d="M5 13.8L7.8 13.8L10.6 12.3L13.4 13.8L16.2 12.3L19 13.8V18.2C19 19.19 18.19 20 17.2 20H6.8C5.81 20 5 19.19 5 18.2V13.8Z"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinejoin="round"
      strokeLinecap="round"
    />
  </Svg>
);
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
import { GroupsTabSkeleton } from '../components/common/Skeleton';
import {
  Avatar,
  BalanceSummaryText,
  GROUP_CATEGORY_META,
  GroupsEmptyState,
  GroupDefaultIcon,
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
import { buildPersonRows, PeopleBalancesSection } from '../components/groups/PeopleBalances';
import { ConfirmationsSection } from '../components/groups/ConfirmationsSection';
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
  kind:
    | 'group'
    | 'userProfile'
    | 'friendId'
    | 'secureLink'
    | 'groupInvite'
    | 'sharedExpense'
    | 'invitations'
    | 'friendRequests';
  id: string;
}

interface GroupsScreenProps {
  onRefresh?: () => Promise<void> | void;
  onScrollingChange?: (isScrolling: boolean) => void;
  onHorizontalScrollLock?: (locked: boolean) => void;
  onOpenAccount?: () => void;
  deepLinkRequest?: GroupsDeepLinkRequest | null;
}

interface GroupCardItemProps {
  grp: GroupSummaryView;
  c: Palette;
  isDark: boolean;
  isFirst: boolean;
  onPress: (groupId: string) => void;
  onLongPress: (grp: GroupSummaryView) => void;
}

const GroupCardItem: React.FC<GroupCardItemProps> = React.memo(
  ({ grp, c, isDark, onPress, onLongPress }) => {
    const catMeta = GROUP_CATEGORY_META[grp.category] ?? GROUP_CATEGORY_META.OTHER;
    return (
      <TouchableOpacity
        onPressIn={() => prefetchGroupDetail(grp.id)}
        onPress={() => onPress(grp.id)}
        onLongPress={() => onLongPress(grp)}
        delayLongPress={320}
        delayPressIn={0}
        activeOpacity={0.78}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          backgroundColor: isDark ? '#141416' : '#FFFFFF',
          borderRadius: 18,
          borderWidth: 1,
          borderColor: isDark ? '#29292C' : '#DCE3F0',
          paddingHorizontal: 14,
          paddingVertical: 13,
          gap: 11,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, minWidth: 0 }}>
          {grp.imageUrl ? (
            <Image
              source={{ uri: grp.imageUrl }}
              style={{ width: 42, height: 42, borderRadius: 13 }}
              resizeMode="cover"
            />
          ) : (
            <GroupDefaultIcon category={grp.category} size={42} borderRadius={13} iconSize={19} />
          )}
          <View style={{ flex: 1, gap: 4, minWidth: 0 }}>
            <Text
              style={{
                fontSize: 15.5,
                fontWeight: '700',
                color: isDark ? '#F8F8FA' : '#031D44',
                letterSpacing: -0.25,
              }}
              numberOfLines={1}
            >
              {grp.name}
            </Text>

            {grp.membersPreview.length > 0 ? (
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                {grp.membersPreview.slice(0, 3).map((m, idx) => (
                  <View
                    key={m.id}
                    style={{
                      marginLeft: idx === 0 ? 0 : -7,
                      borderRadius: 12,
                      borderWidth: 1.5,
                      borderColor: isDark ? '#141416' : '#FFFFFF',
                    }}
                  >
                    <Avatar
                      name={m.displayName}
                      avatarUrl={m.avatarUrl}
                      isGuest={m.isGuest}
                      size={19}
                    />
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ alignItems: 'flex-end', gap: 2 }}>
            <BalanceSummaryText
              amountMinor={grp.myNetBalanceMinor}
              currency={grp.currency}
              direction={grp.balanceDirection}
            />
            {grp.hasOtherCurrencyBalances ? (
              <Text style={{ fontSize: 10.5, color: isDark ? '#8F8F9A' : '#64748B' }}>
                +{' '}
                {(grp.balancesByCurrency ?? [])
                  .filter((b) => b.currency !== grp.currency && b.netMinor !== '0')
                  .map((b) => b.currency)
                  .join(', ')}
              </Text>
            ) : null}
          </View>
          <AppIcon name="ChevronRight" size={15} color={isDark ? '#71717A' : '#94A3B8'} />
        </View>
      </TouchableOpacity>
    );
  },
);

export const GroupsScreen: React.FC<GroupsScreenProps> = React.memo(({
  onRefresh,
  onScrollingChange,
  onHorizontalScrollLock,
  onOpenAccount,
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
    } else if (deepLinkRequest.kind === 'friendId') {
      setFriendDetailUserId(deepLinkRequest.id);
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
    try {
      await Promise.allSettled([
        Promise.resolve(onRefresh?.()),
        refetchGroups(),
        refetchOverall(),
        refetchPeople(),
        refetchRequests(),
        refetchInvites(),
      ]);
    } finally {
      setRefreshing(false);
    }
  }, [
    showBottomNav,
    onRefresh,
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
  const peopleRowsCount = useMemo(
    () => (peopleData ? buildPersonRows(peopleData.people ?? []).length : undefined),
    [peopleData],
  );
  const primarySummary = useMemo(() => {
    if (currencySummaries.length === 0) return null;
    return currencySummaries.find((x) => x.currency === 'INR') ?? currencySummaries[0];
  }, [currencySummaries]);
  const showHeroFooterProp =
    currencySummaries.length > 0 ? true : overallData || peopleData ? false : undefined;
  const showSplitBarProp = useMemo(() => {
    if (primarySummary) {
      try {
        return (
          BigInt(primarySummary.youAreOwedMinor || '0') > 0n &&
          BigInt(primarySummary.youOweMinor || '0') > 0n
        );
      } catch {
        return false;
      }
    }
    return overallData || peopleData ? false : undefined;
  }, [primarySummary, overallData, peopleData]);
  const showFullSkeleton = refreshing || (groupsLoading && !groupsData && !groupsError);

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
            colors={[isDark ? '#FF9D43' : '#084887', isDark ? '#6BDFB9' : '#059669']}
            tintColor={isDark ? '#FF9D43' : '#084887'}
            progressBackgroundColor={isDark ? '#141416' : '#FFFFFF'}
          />
        }
      >
        {/* 1. Header (always fixed, never skeletonized) */}
        <View style={styles.header}>
          <View>
            <Text style={styles.headerCaption}>COLLABORATIVE</Text>
            <Text style={styles.headerTitle}>Groups</Text>
          </View>
          <TouchableOpacity
            style={styles.newGroupBtn}
            delayPressIn={0}
            activeOpacity={0.78}
            onPress={() => setCreateGroupOpen(true)}
          >
            <AppIcon
              name="Plus"
              size={15}
              color={isDark ? '#F9AB55' : c.navyPrimary}
              strokeWidth={2.5}
            />
            <Text style={styles.newGroupBtnText}>New Group</Text>
          </TouchableOpacity>
        </View>

        {showFullSkeleton ? (
          <GroupsTabSkeleton
            embedded
            groupCount={groupsData ? groups.length : undefined}
            peopleCount={peopleRowsCount}
            showInvitesBanner={invitesData ? pendingInvitesCount > 0 : undefined}
            showSplitBar={showSplitBarProp}
            showHeroFooter={showHeroFooterProp}
            showFriendsBadge={requestsData ? pendingRequestsCount > 0 : undefined}
          />
        ) : (
        <>

        {/* Missing UPI ID Warning Banner */}
        {user && !user.upiId?.trim() ? (
          <TouchableOpacity
            delayPressIn={0}
            activeOpacity={0.8}
            onPress={onOpenAccount}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              paddingHorizontal: 14,
              paddingVertical: 11,
              borderRadius: 16,
              backgroundColor: isDark ? 'rgba(245, 158, 11, 0.12)' : '#FFFBEB',
              borderWidth: 1,
              borderColor: isDark ? 'rgba(245, 158, 11, 0.3)' : '#FDE68A',
            }}
          >
            <AppIcon
              name="AlertTriangle"
              size={17}
              color={isDark ? '#FBBF24' : '#B45309'}
            />
            <Text
              style={{
                flex: 1,
                fontSize: 13,
                fontWeight: '700',
                color: isDark ? '#FDE68A' : '#92400E',
              }}
              numberOfLines={1}
            >
              Add your UPI ID in Account
            </Text>
            <AppIcon
              name="ChevronRight"
              size={15}
              color={isDark ? '#FBBF24' : '#B45309'}
            />
          </TouchableOpacity>
        ) : null}

        {/* 2. Overall Balance Hero Card (matches Insights warm obsidian / luminous white design) */}
        <TouchableOpacity
          activeOpacity={0.9}
          delayPressIn={0}
          onPress={() => setOverallBalancesOpen(true)}
          style={styles.heroCard}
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
                <LinearGradient id="groupsHeroGrad" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor={isDark ? '#1D1918' : '#FFFFFF'} stopOpacity="1" />
                  <Stop offset="1" stopColor={isDark ? '#141416' : '#F7FAFE'} stopOpacity="1" />
                </LinearGradient>
                <RadialGradient id="groupsHeroGlow" cx="98" cy="0" r="80" fx="98" fy="0" gradientUnits="userSpaceOnUse">
                  <Stop offset="0" stopColor={isDark ? '#4A2C19' : '#FFEAD1'} stopOpacity={isDark ? '0.62' : '0.78'} />
                  <Stop offset="1" stopColor={isDark ? '#1D1918' : '#FFFFFF'} stopOpacity="0" />
                </RadialGradient>
              </Defs>
              <Rect x="0" y="0" width="100" height="100" fill="url(#groupsHeroGrad)" />
              <Rect x="0" y="0" width="100" height="100" fill="url(#groupsHeroGlow)" />
            </Svg>
          </View>

          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={styles.heroLabel}>Overall balance</Text>
            <View style={styles.viewAllPill}>
              <Text style={styles.viewAllPillText}>View all</Text>
              <AppIcon
                name="ChevronRight"
                size={13}
                color={isDark ? '#B9B9C1' : '#475569'}
              />
            </View>
          </View>

          {currencySummaries.length === 0 ? (
            <View style={{ marginTop: 10, gap: 4 }}>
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
              const formattedFull = formatPaise(cur.netMinor.replace(/^-/, ''), {
                currencySymbol: sym,
              });
              const dotIdx = formattedFull.lastIndexOf('.');
              const wholePart = dotIdx >= 0 ? formattedFull.slice(0, dotIdx) : formattedFull;
              const fracPart = dotIdx >= 0 ? formattedFull.slice(dotIdx) : '';
              const owedBig = BigInt(cur.youAreOwedMinor || '0');
              const oweBig = BigInt(cur.youOweMinor || '0');
              const bothActive = owedBig > 0n && oweBig > 0n;
              const green = isDark ? '#6BDFB9' : '#059669';
              const rose = isDark ? '#FB7185' : '#E11D48';
              return (
                <View style={{ gap: 12, marginTop: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10 }}>
                    <Text
                      style={[
                        styles.heroAmount,
                        !isZero && { color: isNegative ? rose : green },
                      ]}
                      numberOfLines={1}
                    >
                      {wholePart}
                      {fracPart ? (
                        <Text
                          style={[
                            styles.heroFraction,
                            !isZero && { color: isNegative ? rose : green },
                          ]}
                        >
                          {fracPart}
                        </Text>
                      ) : null}
                    </Text>
                  </View>

                  {bothActive ? (
                    <View
                      style={{
                        flexDirection: 'row',
                        height: 6,
                        borderRadius: 4,
                        gap: 3,
                        overflow: 'hidden',
                      }}
                    >
                      <View
                        style={{
                          flex: Math.max(1, Number((owedBig * 1000n) / (owedBig + oweBig))),
                          backgroundColor: green,
                          borderRadius: 2,
                        }}
                      />
                      <View
                        style={{
                          flex: Math.max(1, Number((oweBig * 1000n) / (owedBig + oweBig))),
                          backgroundColor: rose,
                          borderRadius: 2,
                        }}
                      />
                    </View>
                  ) : null}

                  {/* Clean hairline-divided pair matching Insights hero footer */}
                  <View
                    style={{
                      flexDirection: 'row',
                      borderTopWidth: StyleSheet.hairlineWidth,
                      borderTopColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(3,29,68,0.08)',
                      paddingTop: 13,
                    }}
                  >
                    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingRight: 8 }}>
                      <View
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 17,
                          backgroundColor: isDark ? 'rgba(107,223,185,0.14)' : 'rgba(5,150,105,0.11)',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <AppIcon name="ArrowDownLeft" size={16} color={green} strokeWidth={2.2} />
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={{ fontSize: 11.5, color: isDark ? '#B9B9C1' : '#64748B' }}>
                          Receivable
                        </Text>
                        <Text
                          style={{
                            fontSize: 16.5,
                            fontWeight: '700',
                            color: owedBig > 0n ? green : isDark ? '#F8F8FA' : '#031D44',
                            fontVariant: ['tabular-nums'],
                          }}
                          numberOfLines={1}
                        >
                          {formatPaise(cur.youAreOwedMinor, { currencySymbol: sym })}
                        </Text>
                      </View>
                    </View>

                    <View
                      style={{
                        flex: 1,
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 10,
                        paddingLeft: 14,
                        borderLeftWidth: StyleSheet.hairlineWidth,
                        borderLeftColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(3,29,68,0.08)',
                      }}
                    >
                      <View
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 17,
                          backgroundColor: isDark ? 'rgba(251,113,133,0.14)' : 'rgba(225,29,72,0.10)',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <AppIcon name="ArrowUpRight" size={16} color={rose} strokeWidth={2.2} />
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={{ fontSize: 11.5, color: isDark ? '#B9B9C1' : '#64748B' }}>
                          Payable
                        </Text>
                        <Text
                          style={{
                            fontSize: 16.5,
                            fontWeight: '700',
                            color: oweBig > 0n ? rose : isDark ? '#F8F8FA' : '#031D44',
                            fontVariant: ['tabular-nums'],
                          }}
                          numberOfLines={1}
                        >
                          {formatPaise(cur.youOweMinor, { currencySymbol: sym })}
                        </Text>
                      </View>
                    </View>
                  </View>

                  {otherCurrenciesCount > 0 ? (
                    <Text
                      style={{
                        fontSize: 11.5,
                        color: isDark ? '#8F8F9A' : '#64748B',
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

        {/* 3. Compact Full-Pill Quick Actions Row */}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {[
            {
              key: 'friends',
              label: 'Friends',
              icon: 'Users' as const,
              badge: pendingRequestsCount > 0 ? pendingRequestsCount : undefined,
              iconBg: isDark ? 'rgba(184,185,252,0.16)' : 'rgba(67,56,202,0.10)',
              iconColor: isDark ? '#B8B9FC' : '#4338CA',
              borderColor:
                pendingRequestsCount > 0
                  ? isDark
                    ? 'rgba(255,157,67,0.52)'
                    : '#F59E0B'
                  : undefined,
              onPress: () => setFriendsOpen(true),
            },
            {
              key: 'split',
              label: 'Split',
              icon: 'Plus' as const,
              iconBg: isDark ? 'rgba(255,157,67,0.16)' : 'rgba(8,72,135,0.10)',
              iconColor: isDark ? '#FF9D43' : '#084887',
              onPress: () => openAddExpense(),
            },
            {
              key: 'archived',
              label: 'Archived',
              icon: 'Archive' as const,
              iconBg: isDark ? 'rgba(255,255,255,0.09)' : '#EEF2F7',
              iconColor: isDark ? '#B9B9C1' : '#475569',
              onPress: () => setArchivedOpen(true),
            },
          ].map((act) => (
            <TouchableOpacity
              key={act.key}
              testID={`groups-action-${act.key}`}
              delayPressIn={0}
              onPress={act.onPress}
              activeOpacity={0.8}
              style={[
                styles.quickActionPill,
                act.borderColor ? { borderColor: act.borderColor } : null,
              ]}
            >
              <View
                style={[
                  styles.quickActionIconCircle,
                  { backgroundColor: act.iconBg },
                ]}
              >
                {act.key === 'split' ? (
                  <SplitReceiptIcon size={16} color={act.iconColor} />
                ) : (
                  <AppIcon
                    name={act.icon}
                    size={14}
                    color={act.iconColor}
                    strokeWidth={2.1}
                  />
                )}
              </View>
              <Text style={styles.quickActionText} numberOfLines={1}>
                {act.label}
              </Text>
              {act.badge ? (
                <View style={styles.quickActionBadge}>
                  <Text style={styles.quickActionBadgeText}>
                    {act.badge > 99 ? '99+' : act.badge}
                  </Text>
                </View>
              ) : null}
            </TouchableOpacity>
          ))}
        </View>

        {/* 4. Pending Group Invitations Banner */}
        {pendingInvitesCount > 0 ? (
          <TouchableOpacity
            delayPressIn={0}
            activeOpacity={0.8}
            onPress={() => setInvitationsOpen(true)}
            style={styles.bannerCard}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 11,
                  backgroundColor: isDark ? 'rgba(255,157,67,0.14)' : 'rgba(245,138,7,0.12)',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <AppIcon name="Mail" size={17} color={isDark ? '#FF9D43' : '#D97706'} />
              </View>
              <Text style={{ fontSize: 14, fontWeight: '700', color: isDark ? '#F8F8FA' : '#031D44' }}>
                {pendingInvitesCount} pending group{' '}
                {pendingInvitesCount === 1 ? 'invitation' : 'invitations'}
              </Text>
            </View>
            <AppIcon name="ChevronRight" size={17} color={isDark ? '#8F8F9A' : '#64748B'} />
          </TouchableOpacity>
        ) : null}

        {/* Pending Payment Confirmations (same tile style as People) */}
        <ConfirmationsSection
          onOpenFriend={handleOpenFriend}
          onHorizontalScrollLock={onHorizontalScrollLock}
        />

        {/* 5. People: one net balance per person across all groups */}
        <PeopleBalancesSection
          onOpenFriend={handleOpenFriend}
          onHorizontalScrollLock={onHorizontalScrollLock}
        />

        {/* 6. Active Groups List (single cohesive grouped card matching Insights) */}
        <View style={{ gap: 10 }}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Your Groups</Text>
            <Text style={{ fontSize: 12.5, color: isDark ? '#8F8F9A' : '#64748B', fontWeight: '600' }}>
              {groups.length} active
            </Text>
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
            <View style={{ gap: 10 }}>
              {groups.map((grp, idx) => (
                <GroupCardItem
                  key={grp.id}
                  grp={grp}
                  c={c}
                  isDark={isDark}
                  isFirst={idx === 0}
                  onPress={handleSelectGroup}
                  onLongPress={handleLongPressGroup}
                />
              ))}
            </View>
          )}
        </View>
        </>
        )}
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
                <GroupDefaultIcon
                  category={actionMenuGroup.category}
                  size={42}
                  borderRadius={12}
                  iconSize={18}
                />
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
              delayPressIn={0}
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
              delayPressIn={0}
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
              delayPressIn={0}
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
      justifyContent: 'center',
      gap: 5,
      height: 36,
      paddingHorizontal: 14,
      borderRadius: 999,
      backgroundColor: isDark ? '#000000' : '#EDF3FA',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(245, 138, 7, 0.4)' : '#CFE0F2',
      shadowColor: isDark ? '#000000' : c.navyPrimary,
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: isDark ? 0 : 0.1,
      shadowRadius: 8,
      elevation: isDark ? 0 : 2,
    },
    newGroupBtnText: {
      color: isDark ? '#F9AB55' : c.navyPrimary,
      fontWeight: '700',
      fontSize: 13.5,
    },
    heroCard: {
      backgroundColor: isDark ? '#141416' : '#FFFFFF',
      borderRadius: 24,
      paddingHorizontal: 19,
      paddingVertical: 18,
      borderWidth: 1,
      borderColor: isDark ? '#36302D' : '#DCE3F0',
    },
    viewAllPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
      backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : '#F1F5FA',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.1)' : '#DCE3F0',
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 999,
    },
    viewAllPillText: {
      fontSize: 12,
      fontWeight: '600',
      color: isDark ? '#F8F8FA' : '#031D44',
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
      fontSize: 13,
      fontWeight: '600',
      color: isDark ? '#B9B9C1' : '#64748B',
    },
    heroAmount: {
      fontSize: 34,
      fontWeight: '800',
      color: isDark ? '#F8F8FA' : '#031D44',
      letterSpacing: -1.2,
      includeFontPadding: false,
      fontVariant: ['tabular-nums'],
    },
    heroFraction: {
      fontSize: 25,
      fontWeight: '700',
      color: isDark ? '#D8D6DA' : '#475569',
      letterSpacing: -0.6,
    },
    heroSubtext: {
      fontSize: 12.5,
      color: isDark ? '#8F8F9A' : '#64748B',
      fontWeight: '500',
    },
    quickActionPill: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-start',
      gap: 4,
      paddingLeft: 7,
      paddingRight: 11,
      paddingVertical: 7,
      minHeight: 42,
      borderRadius: 999,
      backgroundColor: isDark ? '#141416' : '#FFFFFF',
      borderWidth: 1,
      borderColor: isDark ? '#29292C' : '#DCE3F0',
    },
    quickActionIconCircle: {
      width: 27,
      height: 27,
      borderRadius: 13.5,
      alignItems: 'center',
      justifyContent: 'center',
    },
    quickActionBadge: {
      position: 'absolute',
      top: -5,
      right: -3,
      minWidth: 17,
      height: 17,
      borderRadius: 8.5,
      backgroundColor: isDark ? '#FB7185' : '#E11D48',
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 4,
      borderWidth: 1.5,
      borderColor: isDark ? '#141416' : '#FFFFFF',
    },
    quickActionBadgeText: {
      fontSize: 9.5,
      fontWeight: '800',
      color: '#FFFFFF',
    },
    quickActionText: {
      flex: 1,
      textAlign: 'center',
      fontSize: 12.5,
      fontWeight: '700',
      color: isDark ? '#F8F8FA' : '#031D44',
    },
    bannerCard: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: 13,
      borderRadius: 18,
      backgroundColor: isDark ? '#141416' : '#FFFFFF',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255,157,67,0.4)' : '#F9C480',
    },
    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 4,
    },
    sectionTitle: {
      fontSize: 19,
      fontWeight: '700',
      color: isDark ? '#F8F8FA' : '#031D44',
      letterSpacing: -0.4,
    },
    groupsListCard: {
      backgroundColor: isDark ? '#141416' : '#FFFFFF',
      borderRadius: 23,
      borderWidth: 1,
      borderColor: isDark ? '#29292C' : '#DCE3F0',
      paddingHorizontal: 17,
      overflow: 'hidden',
    },
  });
