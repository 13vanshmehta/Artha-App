import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Image,
  Platform,
} from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { BottomSheetModal } from '../common/BottomSheetModal';
import { AppIcon } from '../icons/AppIcon';
import {useRequests} from './RequestSheet';
import { PaidForContext, PaidForSheet } from './PaidForSheet';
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
  const requests=useRequests();
  const { user: me } = useAuth();
  const [paidForCtx, setPaidForCtx] = useState<PaidForContext | null>(null);
  const { colors: c, isDark } = useTheme();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const { data: friend, isLoading, isError, error, refetch } = useFriendDetail(
    visible ? userId : null,
  );
  const { data: groupsListData } = useGroupsList(false);
  const { data: acceptedConnectionsData } = useConnections();
  const [expenses, setExpenses] = useState<SharedExpenseView[]>([]);
  const [settlements, setSettlements] = useState<SettlementView[]>([]);
  const [breakdownExpanded, setBreakdownExpanded] = useState(true);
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
      const entry = queryClient.getEntry(groupsQueryKeys.friendExpenses(userId));
      if (!entry.isStale || entry.status === 'loading') return;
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
    requests.open({debtorId:friend.user.id,currency:owed.currency});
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
              {/* Editorial Full-Bleed Gradient Portrait Card (Exact Card 3 Match) */}
              <View
                style={{
                  marginHorizontal: 14,
                  marginTop: 8,
                  marginBottom: 14,
                  padding: 9,
                  borderRadius: 34,
                  backgroundColor: isDark ? '#000000' : '#FFFFFF',
                  borderWidth: 1,
                  borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : '#E5E9F2',
                  shadowColor: isDark ? '#000000' : '#334155',
                  shadowOffset: { width: 0, height: 14 },
                  shadowOpacity: isDark ? 0 : 0.12,
                  shadowRadius: 24,
                  elevation: isDark ? 0 : 5,
                }}
              >
                <View
                  style={{
                    width: '100%',
                    height: 410,
                    borderRadius: 26,
                    overflow: 'hidden',
                    backgroundColor: isDark ? '#111114' : '#334155',
                    position: 'relative',
                    justifyContent: 'flex-end',
                  }}
                >
                  {friend.user.avatarUrl ? (
                    <Image
                      source={{
                        uri: friend.user.avatarUrl.includes('googleusercontent.com')
                          ? friend.user.avatarUrl.replace(/=s\d+(-c)?\b/, '=s800-c')
                          : friend.user.avatarUrl,
                      }}
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        right: 0,
                        bottom: 0,
                        width: '100%',
                        height: '100%',
                      }}
                      resizeMode="cover"
                    />
                  ) : (
                    <View
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        right: 0,
                        bottom: 0,
                        alignItems: 'center',
                        justifyContent: 'center',
                        paddingBottom: 70,
                        backgroundColor: isDark ? '#0F172A' : '#1E293B',
                      }}
                    >
                      <Avatar
                        name={friend.user.displayName}
                        avatarUrl={null}
                        size={118}
                      />
                    </View>
                  )}

                  {/* Smooth feathered bottom scrim (airy, exact Card 3 look) */}
                  <Svg
                    pointerEvents="none"
                    style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      bottom: 0,
                      height: 220,
                    }}
                    width="100%"
                    height="100%"
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                  >
                    <Defs>
                      <LinearGradient id="profileCardScrim" x1="0" y1="0" x2="0" y2="1">
                        <Stop offset="0" stopColor="#000000" stopOpacity="0" />
                        <Stop offset="0.38" stopColor="#000000" stopOpacity="0.2" />
                        <Stop offset="0.72" stopColor="#000000" stopOpacity="0.54" />
                        <Stop offset="1" stopColor="#000000" stopOpacity="0.82" />
                      </LinearGradient>
                    </Defs>
                    <Rect x="0" y="0" width="100" height="100" fill="url(#profileCardScrim)" />
                  </Svg>

                  {/* Floating glass Back button */}
                  <TouchableOpacity
                    onPress={onClose}
                    accessibilityRole="button"
                    accessibilityLabel="Go back"
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    style={{
                      position: 'absolute',
                      top: 14,
                      left: 14,
                      width: 38,
                      height: 38,
                      borderRadius: 19,
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: 'rgba(0, 0, 0, 0.42)',
                      borderWidth: 1,
                      borderColor: 'rgba(255, 255, 255, 0.25)',
                    }}
                    delayPressIn={0}
                  >
                    <AppIcon name="ChevronLeft" size={20} color="#FFFFFF" />
                  </TouchableOpacity>

                  {/* Overlaid White Identity & Stats (Card 3) */}
                  <View style={{ paddingHorizontal: 18, paddingBottom: 18, gap: 6 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Text
                        style={{
                          fontSize: 25,
                          fontWeight: '800',
                          color: '#FFFFFF',
                          letterSpacing: -0.4,
                          flexShrink: 1,
                        }}
                        numberOfLines={1}
                      >
                        {friend.user.displayName}
                      </Text>
                      <View
                        style={{
                          width: 22,
                          height: 22,
                          borderRadius: 11,
                          backgroundColor: '#FFFFFF',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <AppIcon name="Check" size={13} color="#0F172A" strokeWidth={3} />
                      </View>
                    </View>

                    {friend.user.username ? (
                      <Text
                        style={{
                          fontSize: 14,
                          color: 'rgba(255, 255, 255, 0.85)',
                          fontWeight: '500',
                        }}
                      >
                        @{friend.user.username}
                      </Text>
                    ) : null}

                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginTop: 6,
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                          <AppIcon name="Users" size={14} color="rgba(255, 255, 255, 0.85)" />
                          <Text style={{ fontSize: 13.5, fontWeight: '700', color: '#FFFFFF' }}>
                            {(friend.groupBalances ?? []).length}
                          </Text>
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                          <AppIcon name="Receipt" size={14} color="rgba(255, 255, 255, 0.85)" />
                          <Text style={{ fontSize: 13.5, fontWeight: '700', color: '#FFFFFF' }}>
                            {expenses.length}
                          </Text>
                        </View>
                      </View>

                      {friend.user.connectionStatus === 'NONE' ? (
                        <TouchableOpacity
                          activeOpacity={0.85}
                          onPress={async () => {
                            try {
                              await socialApi.sendConnectionRequest(friend.user.id);
                              toast.success(
                                `Friend request sent to ${friend.user.displayName}.`,
                                'Request Sent',
                              );
                              refetch();
                            } catch (err: any) {
                              const { title, message } = describeApiError(
                                err,
                                'send friend request',
                              );
                              toast.error(message, title);
                            }
                          }}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 5,
                            paddingHorizontal: 14,
                            paddingVertical: 8,
                            borderRadius: 999,
                            backgroundColor: '#FFFFFF',
                          }}
                          delayPressIn={0}
                        >
                          <Text style={{ fontSize: 13, fontWeight: '700', color: '#0F172A' }}>
                            Add Friend
                          </Text>
                          <AppIcon name="UserPlus" size={14} color="#0F172A" strokeWidth={2.4} />
                        </TouchableOpacity>
                      ) : friend.user.connectionStatus === 'REQUEST_SENT' ? (
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 5,
                            paddingHorizontal: 14,
                            paddingVertical: 8,
                            borderRadius: 999,
                            backgroundColor: 'rgba(255, 255, 255, 0.2)',
                            borderWidth: 1,
                            borderColor: 'rgba(255, 255, 255, 0.35)',
                          }}
                        >
                          <Text style={{ fontSize: 13, fontWeight: '700', color: '#FFFFFF' }}>
                            Requested
                          </Text>
                        </View>
                      ) : (
                        <TouchableOpacity
                          activeOpacity={0.85}
                          onPress={() =>
                            onAddDirectExpense({
                              userId: friend.user.id,
                              displayName: friend.user.displayName,
                            })
                          }
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 5,
                            paddingHorizontal: 14,
                            paddingVertical: 8,
                            borderRadius: 999,
                            backgroundColor: '#FFFFFF',
                          }}
                          delayPressIn={0}
                        >
                          <Text style={{ fontSize: 13, fontWeight: '700', color: '#0F172A' }}>
                            Split
                          </Text>
                          <AppIcon name="Plus" size={14} color="#0F172A" strokeWidth={2.5} />
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                </View>
              </View>

              {/* Overall Balance Summary + Expandable Breakdown */}
              <View style={{ paddingHorizontal: 18, gap: 10 }}>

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
                  delayPressIn={0}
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
                  onPress={() => onOpenChat?.(friend.user.id)}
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
                  delayPressIn={0}
                >
                  <AppIcon name="MessageSquare" size={15} color={c.accent} />
                  <Text style={{ fontSize: 13, fontWeight: '700', color: c.textPrimary }}>Message</Text>
                </TouchableOpacity>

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
                    backgroundColor: isDark ? '#000000' : '#EDEFFD',
                    borderWidth: 1,
                    borderColor: isDark ? 'rgba(165, 180, 252, 0.35)' : '#D7DCFA',
                  }}
                  delayPressIn={0}
                >
                  <AppIcon name="Check" size={15} color={isDark ? '#E0E7FF' : '#312E81'} />
                  <Text style={{ fontSize: 13, fontWeight: '700', color: isDark ? '#E0E7FF' : '#312E81' }}>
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
                  delayPressIn={0}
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
                  delayPressIn={0}
                >
                  <AppIcon name="Plus" size={15} color={c.textPrimary} />
                  <Text style={{ fontSize: 13, fontWeight: '700', color: c.textPrimary }}>
                    Split Expense
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  testID="friend-paid-for"
                  onPress={() =>
                    setPaidForCtx({
                      friendUserId: friend.user.id,
                      label: `With ${friend.user.displayName}`,
                      currency: (friend.netAcrossAllByCurrency ?? [])[0]?.currency ?? 'INR',
                      people: [
                        {
                          memberId: friend.user.id,
                          userId: friend.user.id,
                          displayName: friend.user.displayName,
                          avatarUrl: friend.user.avatarUrl,
                        },
                      ],
                    })
                  }
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel={`Paid for or lent money to ${friend.user.displayName}`}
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
                  delayPressIn={0}
                >
                  <AppIcon name="ArrowUpRight" size={15} color={c.textPrimary} />
                  <Text style={{ fontSize: 13, fontWeight: '700', color: c.textPrimary }}>
                    Paid for / Lent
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
      <PaidForSheet
        visible={Boolean(paidForCtx)}
        context={paidForCtx}
        onClose={() => setPaidForCtx(null)}
        onAskToPay={(person) =>
          person.userId
            ? requests.open({ debtorId: person.userId, currency: paidForCtx?.currency ?? 'INR' })
            : undefined
        }
      />
      {requests.sheet}
    </BottomSheetModal>
  );
};
