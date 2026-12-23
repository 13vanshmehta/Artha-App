import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  FlatList,
  Switch,
  Share,
  StyleSheet,
  Animated,
  Easing,
  PermissionsAndroid,
  Platform,
  Linking,
  AppState,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { AccountPageSheetModal } from '../common/AccountPageSheetModal';
import { BottomSheetModal } from '../common/BottomSheetModal';
import { FriendsListSkeleton, FriendsScreenSkeleton, SkeletonBox } from '../common/Skeleton';
import { AppIcon } from '../icons/AppIcon';
import { useTheme } from '../../context/ThemeContext';
import {normalizePhoneE164,openFriendInvitation,shareMessage,buildFriendInvitationMessage} from '../../services/whatsapp';
import {paymentRequestsApi} from '../../api/paymentRequests';
import { useAuth } from '../../context/AuthContext';
import { toast } from '../../context/ToastContext';
import { alert } from '../../context/AlertContext';
import { describeApiError } from '../../utils/apiErrors';
import { formatPaise } from '../../utils/money';
import { getCurrencySymbol } from '../../utils/splitCalculator';
import { socialApi } from '../../api/social';
import {
  ConnectionRequestView,
  ConnectionStatus,
  ConnectionView,
  PersonBalanceView,
  PrivacySettings,
  PublicUserProfile,
  PublicUserSummary,
} from '../../api/groupsTypes';
import {
  invalidateAllSocialViews,
  useConnectionRequests,
  useConnections,
  useMySocialProfile,
  usePeopleBalances,
} from '../../hooks/useGroupsQueries';
import { useSkeletonTransition } from '../../hooks/useSkeletonTransition';
import {
  Avatar,
  GroupsEmptyState,
  GroupsErrorState,
  GroupsLoadingBlock,
  GroupsModalHeader,
  makeSharedGroupStyles,
} from './GroupsSharedUI';

// Recent searches lightweight store (uses MMKV if available, falls back to memory)
// ---------------------------------------------------------------------------
// 1. Friends & Connections Modal
// ---------------------------------------------------------------------------

interface FriendsAndConnectionsModalProps {
  visible: boolean;
  onClose: () => void;
  onOpenDiscover: () => void;
  onOpenQrScanner: () => void;
  onOpenRequests: () => void;
  onSelectFriend: (userId: string) => void;
}

type FriendFilter = 'ALL' | 'OWES_YOU' | 'YOU_OWE' | 'SETTLED';
type FriendSort = 'BALANCE' | 'NAME';

function parseFriendMinor(value?: string): bigint {
  if (!value) return 0n;
  try {
    return BigInt(value);
  } catch {
    return 0n;
  }
}

function absBigInt(v: bigint): bigint {
  return v < 0n ? -v : v;
}

function formatConnectedSince(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Connected';
  return `Since ${d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}`;
}

interface EnrichedFriendItem {
  connection: ConnectionView;
  person: PersonBalanceView | null;
  primaryCurrency: string;
  primaryNetMinor: bigint;
  absNetMinor: bigint;
  otherCurrencies: string[];
  sharedContextLabel: string | null;
  status: 'OWES_YOU' | 'YOU_OWE' | 'SETTLED';
}

interface FriendsRadialFabProps {
  visible: boolean;
  isDark: boolean;
  incomingCount: number;
  onOpenRequests: () => void;
  onOpenDiscover: () => void;
  onOpenQrScanner: () => void;
}

const FriendsRadialFab: React.FC<FriendsRadialFabProps> = React.memo(
  ({ visible, isDark, incomingCount, onOpenRequests, onOpenDiscover, onOpenQrScanner }) => {
    const [expanded, setExpanded] = useState(false);
    const expandedRef = useRef(false);
    const anim = useRef(new Animated.Value(0)).current;

    const runToggle = useCallback(
      (nextState?: boolean) => {
        const target = typeof nextState === 'boolean' ? nextState : !expandedRef.current;
        expandedRef.current = target;
        setExpanded(target);
        anim.stopAnimation();
        Animated.timing(anim, {
          toValue: target ? 1 : 0,
          duration: target ? 165 : 120,
          easing: target ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
          useNativeDriver: true,
        }).start();
      },
      [anim],
    );

    useEffect(() => {
      if (!visible && expandedRef.current) {
        expandedRef.current = false;
        setExpanded(false);
        anim.stopAnimation();
        anim.setValue(0);
      }
    }, [visible, anim]);

    const rose = isDark ? '#FB7185' : '#E11D48';
    const fabBg = isDark ? '#000000' : '#EDF3FA';
    const fabBorder = isDark ? 'rgba(245, 138, 7, 0.45)' : '#CFE0F2';
    const fabTint = isDark ? '#F9AB55' : '#084887';
    const badgeBorder = isDark ? '#000000' : '#F2F3F7';

    const items = useMemo(
      () => [
        {
          key: 'requests',
          testID: 'friends-fab-requests',
          label:
            incomingCount > 0
              ? `Friend requests, ${incomingCount} pending`
              : 'Friend requests',
          icon: 'Bell' as const,
          tx: 0,
          ty: -82,
          badge: incomingCount > 0 ? incomingCount : 0,
          onPress: onOpenRequests,
        },
        {
          key: 'contacts',
          testID: 'friends-fab-contacts',
          label: 'Find by Contacts',
          icon: 'ContactRound' as const,
          tx: -58,
          ty: -58,
          badge: 0,
          onPress: onOpenDiscover,
        },
        {
          key: 'qr',
          testID: 'friends-fab-qr',
          label: 'Add via QR Code',
          icon: 'QrCode' as const,
          tx: -82,
          ty: 0,
          badge: 0,
          onPress: onOpenQrScanner,
        },
      ],
      [incomingCount, onOpenRequests, onOpenDiscover, onOpenQrScanner],
    );

    return (
      <>
        <View
          pointerEvents={expanded ? 'auto' : 'none'}
          style={StyleSheet.absoluteFill}
        >
          <TouchableOpacity
            testID="friends-fab-backdrop"
            activeOpacity={1}
            onPress={() => runToggle(false)}
            style={[StyleSheet.absoluteFill, { backgroundColor: 'transparent' }]}
                      delayPressIn={0}
/>
        </View>

        <View
          pointerEvents="box-none"
          style={{
            position: 'absolute',
            right: 20,
            bottom: 20,
            width: 56,
            height: 56,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {items.map((opt) => (
            <Animated.View
              key={opt.key}
              pointerEvents={expanded ? 'auto' : 'none'}
              style={{
                position: 'absolute',
                left: 4,
                top: 4,
                opacity: anim.interpolate({
                  inputRange: [0, 0.2, 1],
                  outputRange: [0, 1, 1],
                }),
                transform: [
                  {
                    translateX: anim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0, opt.tx],
                    }),
                  },
                  {
                    translateY: anim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0, opt.ty],
                    }),
                  },
                  {
                    scale: anim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.3, 1],
                    }),
                  },
                ],
              }}
            >
              <TouchableOpacity
                testID={opt.testID}
                delayPressIn={0}
                activeOpacity={0.82}
                hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                accessibilityRole="button"
                accessibilityLabel={opt.label}
                onPress={() => {
                  runToggle(false);
                  opt.onPress();
                }}
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: 24,
                  backgroundColor: fabBg,
                  borderWidth: 1,
                  borderColor: fabBorder,
                  alignItems: 'center',
                  justifyContent: 'center',
                  shadowColor: isDark ? '#000000' : '#084887',
                  shadowOffset: { width: 0, height: 4 },
                  shadowOpacity: isDark ? 0.3 : 0.14,
                  shadowRadius: 8,
                  elevation: 5,
                }}
              >
                <AppIcon name={opt.icon} size={20} color={fabTint} strokeWidth={2.1} />
                {opt.badge > 0 ? (
                  <View
                    style={{
                      position: 'absolute',
                      top: -4,
                      right: -4,
                      minWidth: 20,
                      height: 20,
                      borderRadius: 10,
                      paddingHorizontal: 5,
                      backgroundColor: rose,
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderWidth: 2,
                      borderColor: badgeBorder,
                    }}
                  >
                    <Text style={{ fontSize: 10, fontWeight: '800', color: '#FFFFFF' }}>
                      {opt.badge > 99 ? '99+' : opt.badge}
                    </Text>
                  </View>
                ) : null}
              </TouchableOpacity>
            </Animated.View>
          ))}

          <TouchableOpacity
            testID="friends-actions-fab"
            delayPressIn={0}
            activeOpacity={0.88}
            hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
            onPress={() => runToggle()}
            accessibilityRole="button"
            accessibilityLabel={
              expanded
                ? 'Close add friend options'
                : incomingCount > 0
                  ? `Add friends and requests, ${incomingCount} pending`
                  : 'Add friends and requests'
            }
            style={{
              width: 56,
              height: 56,
              borderRadius: 28,
              backgroundColor: fabBg,
              borderWidth: 1,
              borderColor: fabBorder,
              alignItems: 'center',
              justifyContent: 'center',
              shadowColor: isDark ? '#000000' : '#084887',
              shadowOffset: { width: 0, height: 5 },
              shadowOpacity: isDark ? 0.34 : 0.16,
              shadowRadius: 10,
              elevation: 7,
            }}
          >
            <Animated.View
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFill,
                {
                  borderRadius: 28,
                  backgroundColor: '#FFFFFF',
                  borderWidth: 1,
                  borderColor: isDark ? '#FFFFFF' : '#DCE3F0',
                  opacity: anim,
                },
              ]}
            />
            <Animated.View
              pointerEvents="none"
              style={{
                position: 'absolute',
                opacity: anim.interpolate({
                  inputRange: [0, 0.45, 1],
                  outputRange: [1, 0, 0],
                }),
                transform: [
                  {
                    scale: anim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [1, 0.72],
                    }),
                  },
                ],
              }}
            >
              <AppIcon name="UserPlus" size={22} color={fabTint} strokeWidth={2.2} />
            </Animated.View>
            <Animated.View
              pointerEvents="none"
              style={{
                position: 'absolute',
                opacity: anim.interpolate({
                  inputRange: [0, 0.35, 1],
                  outputRange: [0, 1, 1],
                }),
                transform: [
                  {
                    rotate: anim.interpolate({
                      inputRange: [0, 1],
                      outputRange: ['-45deg', '0deg'],
                    }),
                  },
                ],
              }}
            >
              <AppIcon name="X" size={22} color="#0F172A" strokeWidth={2.4} />
            </Animated.View>
            {!expanded && incomingCount > 0 ? (
              <View
                testID="friends-requests-badge"
                style={{
                  position: 'absolute',
                  top: -4,
                  right: -4,
                  minWidth: 22,
                  height: 22,
                  borderRadius: 11,
                  paddingHorizontal: 6,
                  backgroundColor: rose,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderWidth: 2,
                  borderColor: badgeBorder,
                }}
              >
                <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#FFFFFF' }}>
                  {incomingCount > 99 ? '99+' : incomingCount}
                </Text>
              </View>
            ) : null}
          </TouchableOpacity>
        </View>
      </>
    );
  },
);

export const FriendsAndConnectionsModal: React.FC<FriendsAndConnectionsModalProps> = ({
  visible,
  onClose,
  onOpenDiscover,
  onOpenQrScanner,
  onOpenRequests,
  onSelectFriend,
}) => {
  const { colors: c, isDark } = useTheme();
  const { user } = useAuth();
  const [search, setSearch] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [filter, setFilter] = useState<FriendFilter>('ALL');
  const [sortMode, setSortMode] = useState<FriendSort>('BALANCE');
  const [refreshing, setRefreshing] = useState(false);
  const listTransition = useSkeletonTransition(170);

  const { data, isLoading, isError, error, refetch } = useConnections();
  const { data: requestsData, refetch: refetchRequests } = useConnectionRequests();
  const { data: peopleData, refetch: refetchPeople } = usePeopleBalances();
  const { data: myProfile } = useMySocialProfile();

  // Refresh after active frame when app foregrounds or on interval (never stall sheet open!)
  useEffect(() => {
    if (!visible) return;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let rafId: number | null = null;
    const cancelPending = () => {
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };
    const scheduleRefresh = () => {
      cancelPending();
      timerId = setTimeout(() => {
        timerId = null;
        rafId = requestAnimationFrame(() => {
          rafId = null;
          invalidateAllSocialViews();
        });
      }, 120);
    };
    const interval = setInterval(() => {
      if (AppState.currentState === 'active') {
        scheduleRefresh();
      }
    }, 30000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        scheduleRefresh();
      }
    });
    return () => {
      cancelPending();
      clearInterval(interval);
      sub.remove();
    };
  }, [visible]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.allSettled([refetch(), refetchRequests(), refetchPeople()]);
    } finally {
      setRefreshing(false);
    }
  }, [refetch, refetchRequests, refetchPeople]);

  const rawConnections = data?.items ?? [];
  const incomingCount = requestsData?.incoming?.length ?? 0;

  const peopleByUserId = useMemo(() => {
    const map = new Map<string, PersonBalanceView>();
    for (const p of peopleData?.people ?? []) {
      if (p.userId) map.set(p.userId, p);
    }
    return map;
  }, [peopleData?.people]);

  const primaryCircleCurrency = useMemo(() => {
    const counts = new Map<string, number>();
    for (const conn of rawConnections) {
      const p = peopleByUserId.get(conn.userId);
      if (!p) continue;
      for (const b of p.balancesByCurrency ?? []) {
        if (parseFriendMinor(b.netMinor) !== 0n) {
          counts.set(b.currency, (counts.get(b.currency) ?? 0) + 1);
        }
      }
    }
    if (counts.has('INR') || counts.size === 0) return 'INR';
    let best = 'INR';
    let bestCount = -1;
    for (const [cur, count] of counts.entries()) {
      if (count > bestCount) {
        best = cur;
        bestCount = count;
      }
    }
    return best;
  }, [rawConnections, peopleByUserId]);

  const enrichedFriends = useMemo<EnrichedFriendItem[]>(() => {
    return rawConnections.map((conn) => {
      const person = peopleByUserId.get(conn.userId) ?? null;
      const nonZero = (person?.balancesByCurrency ?? []).filter(
        (b) => parseFriendMinor(b.netMinor) !== 0n,
      );
      const preferred =
        nonZero.find((b) => b.currency === primaryCircleCurrency) ?? nonZero[0] ?? null;
      const primaryNetMinor = preferred ? parseFriendMinor(preferred.netMinor) : 0n;
      const otherCurrencies = preferred
        ? nonZero.filter((b) => b.currency !== preferred.currency).map((b) => b.currency)
        : [];

      let sharedContextLabel: string | null = null;
      const breakdown = person?.breakdown ?? [];
      if (breakdown.length > 0) {
        const groupNames = new Set<string>();
        let hasDirect = false;
        for (const ctx of breakdown) {
          if (ctx.contextType === 'DIRECT') hasDirect = true;
          else groupNames.add(ctx.groupName ?? 'Group');
        }
        const gCount = groupNames.size;
        if (gCount === 1) {
          const singleName = Array.from(groupNames)[0];
          sharedContextLabel = hasDirect ? `${singleName} · Direct` : singleName;
        } else if (gCount > 1) {
          sharedContextLabel = hasDirect ? `${gCount} groups · Direct` : `${gCount} shared groups`;
        } else if (hasDirect) {
          sharedContextLabel = 'Direct splits';
        }
      }

      const status: EnrichedFriendItem['status'] =
        primaryNetMinor > 0n ? 'OWES_YOU' : primaryNetMinor < 0n ? 'YOU_OWE' : 'SETTLED';

      return {
        connection: conn,
        person,
        primaryCurrency: preferred?.currency ?? primaryCircleCurrency,
        primaryNetMinor,
        absNetMinor: absBigInt(primaryNetMinor),
        otherCurrencies,
        sharedContextLabel,
        status,
      };
    });
  }, [rawConnections, peopleByUserId, primaryCircleCurrency]);

  const circleStats = useMemo(() => {
    let totalOwedToYou = 0n;
    let totalYouOwe = 0n;
    let owesYouCount = 0;
    let youOweCount = 0;
    let settledCount = 0;
    const otherCurrencySet = new Set<string>();

    for (const item of enrichedFriends) {
      if (item.status === 'OWES_YOU') owesYouCount += 1;
      else if (item.status === 'YOU_OWE') youOweCount += 1;
      else settledCount += 1;

      const balances = item.person?.balancesByCurrency ?? [];
      for (const b of balances) {
        const net = parseFriendMinor(b.netMinor);
        if (net === 0n) continue;
        if (b.currency === primaryCircleCurrency) {
          if (net > 0n) totalOwedToYou += net;
          else totalYouOwe += -net;
        } else {
          otherCurrencySet.add(b.currency);
        }
      }
    }

    return {
      totalOwedToYou,
      totalYouOwe,
      owesYouCount,
      youOweCount,
      settledCount,
      openCount: owesYouCount + youOweCount,
      otherCurrenciesCount: otherCurrencySet.size,
    };
  }, [enrichedFriends, primaryCircleCurrency]);

  const filteredFriends = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = enrichedFriends.filter((item) => {
      if (filter !== 'ALL' && item.status !== filter) return false;
      if (!q) return true;
      return (
        item.connection.displayName.toLowerCase().includes(q) ||
        Boolean(item.connection.username?.toLowerCase().includes(q)) ||
        Boolean(item.sharedContextLabel?.toLowerCase().includes(q))
      );
    });

    return filtered.sort((a, b) => {
      if (sortMode === 'NAME') {
        return a.connection.displayName.localeCompare(b.connection.displayName);
      }
      // Balance mode: open balances first (largest abs amount desc), then A-Z
      const aOpen = a.absNetMinor > 0n ? 1 : 0;
      const bOpen = b.absNetMinor > 0n ? 1 : 0;
      if (aOpen !== bOpen) return bOpen - aOpen;
      if (a.absNetMinor !== b.absNetMinor) return b.absNetMinor > a.absNetMinor ? 1 : -1;
      return a.connection.displayName.localeCompare(b.connection.displayName);
    });
  }, [enrichedFriends, filter, search, sortMode]);

  const cardBg = isDark ? '#141416' : '#FFFFFF';
  const heroBg = isDark ? '#141416' : '#FFFFFF';
  const cardBorder = isDark ? '#29292C' : '#DCE3F0';
  const heroBorder = isDark ? '#36302D' : '#DCE3F0';
  const hairline = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(3,29,68,0.08)';
  const textPrimary = isDark ? '#F8F8FA' : '#031D44';
  const textMuted = isDark ? '#8F8F9A' : '#64748B';
  const accent = isDark ? '#FF9D43' : '#084887';
  const green = isDark ? '#6BDFB9' : '#059669';
  const rose = isDark ? '#FB7185' : '#E11D48';
  const periwinkle = isDark ? '#B8B9FC' : '#4338CA';
  const sym = getCurrencySymbol(primaryCircleCurrency);

  const bothBalanceSides = circleStats.totalOwedToYou > 0n && circleStats.totalYouOwe > 0n;
  const owedFlex = bothBalanceSides
    ? Math.max(
        10,
        Math.min(
          90,
          Number(
            (circleStats.totalOwedToYou * 100n) /
              (circleStats.totalOwedToYou + circleStats.totalYouOwe),
          ),
        ),
      )
    : 50;

  const sheetSubtitle =
    isLoading && rawConnections.length === 0
      ? 'Loading your circle...'
      : rawConnections.length === 0
        ? 'Connect & split effortlessly'
        : `${rawConnections.length} connected · ${
            circleStats.openCount > 0
              ? `${circleStats.openCount} open ${circleStats.openCount === 1 ? 'balance' : 'balances'}`
              : 'All settled'
          }`;

  const previewAvatars = rawConnections.slice(0, 4);
  const overflowCount = Math.max(0, rawConnections.length - 4);
  const hasActiveFilter = search.trim().length > 0 || filter !== 'ALL';

  const headerNode = (
    <View style={{ gap: 14, paddingBottom: 10 }}>
      {/* 1. Friends Overview Hero Card */}
      <View
        style={{
          borderRadius: 24,
          paddingHorizontal: 18,
          paddingVertical: 16,
          backgroundColor: heroBg,
          borderWidth: 1,
          borderColor: heroBorder,
          gap: 13,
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
              <LinearGradient id="friendsHeroGrad" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={isDark ? '#1D1918' : '#FFFFFF'} stopOpacity="1" />
                <Stop offset="1" stopColor={isDark ? '#141416' : '#F7FAFE'} stopOpacity="1" />
              </LinearGradient>
              <RadialGradient
                id="friendsHeroGlow"
                cx="98"
                cy="0"
                r="82"
                fx="98"
                fy="0"
                gradientUnits="userSpaceOnUse"
              >
                <Stop
                  offset="0"
                  stopColor={isDark ? '#4A2C19' : '#FFEAD1'}
                  stopOpacity={isDark ? '0.62' : '0.78'}
                />
                <Stop offset="1" stopColor={isDark ? '#1D1918' : '#FFFFFF'} stopOpacity="0" />
              </RadialGradient>
            </Defs>
            <Rect x="0" y="0" width="100" height="100" fill="url(#friendsHeroGrad)" />
            <Rect x="0" y="0" width="100" height="100" fill="url(#friendsHeroGlow)" />
          </Svg>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <View style={{ gap: 2 }}>
            <Text
              style={{
                fontSize: 10.5,
                fontWeight: '700',
                letterSpacing: 0.9,
                color: textMuted,
              }}
            >
              YOUR CIRCLE
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 7 }}>
              <Text
                style={{
                  fontSize: 32,
                  fontWeight: '800',
                  color: textPrimary,
                  letterSpacing: -1.1,
                  includeFontPadding: false,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {rawConnections.length}
              </Text>
              <Text style={{ fontSize: 14, fontWeight: '600', color: textMuted }}>
                {rawConnections.length === 1 ? 'friend' : 'friends'}
              </Text>
            </View>
          </View>

          {previewAvatars.length > 0 ? (
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              {previewAvatars.map((item, idx) => (
                <View
                  key={item.userId}
                  style={{
                    marginLeft: idx === 0 ? 0 : -11,
                    borderRadius: 20,
                    borderWidth: 2,
                    borderColor: isDark ? '#1A1716' : '#FFFFFF',
                  }}
                >
                  <Avatar name={item.displayName} avatarUrl={item.avatarUrl} size={34} />
                </View>
              ))}
              {overflowCount > 0 ? (
                <View
                  style={{
                    marginLeft: -10,
                    minWidth: 34,
                    height: 34,
                    borderRadius: 17,
                    paddingHorizontal: 7,
                    borderWidth: 2,
                    borderColor: isDark ? '#1A1716' : '#FFFFFF',
                    backgroundColor: isDark ? '#2B1F17' : '#EAF1FA',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '800',
                      color: isDark ? '#FFB774' : '#031D44',
                    }}
                  >
                    +{overflowCount}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : (
            <View
              style={{
                width: 44,
                height: 44,
                borderRadius: 15,
                backgroundColor: isDark ? 'rgba(255,157,67,0.14)' : 'rgba(8,72,135,0.09)',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <AppIcon name="Users" size={21} color={accent} />
            </View>
          )}
        </View>

        {bothBalanceSides ? (
          <View
            style={{
              flexDirection: 'row',
              height: 5,
              borderRadius: 3,
              gap: 3,
              overflow: 'hidden',
            }}
          >
            <View style={{ flex: owedFlex, backgroundColor: green, borderRadius: 2 }} />
            <View style={{ flex: 100 - owedFlex, backgroundColor: rose, borderRadius: 2 }} />
          </View>
        ) : null}

        <View
          style={{
            flexDirection: 'row',
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: hairline,
            paddingTop: 12,
          }}
        >
          <View style={{ flex: 1, paddingRight: 8, gap: 2 }}>
            <Text style={{ fontSize: 11, fontWeight: '600', color: textMuted }}>Get back</Text>
            <Text
              style={{
                fontSize: 15.5,
                fontWeight: '800',
                color: circleStats.totalOwedToYou > 0n ? green : textPrimary,
                fontVariant: ['tabular-nums'],
              }}
              numberOfLines={1}
            >
              {formatPaise(circleStats.totalOwedToYou.toString(), { currencySymbol: sym })}
            </Text>
          </View>
          <View
            style={{
              flex: 1,
              paddingHorizontal: 10,
              borderLeftWidth: StyleSheet.hairlineWidth,
              borderLeftColor: hairline,
              gap: 2,
            }}
          >
            <Text style={{ fontSize: 11, fontWeight: '600', color: textMuted }}>Need to pay</Text>
            <Text
              style={{
                fontSize: 15.5,
                fontWeight: '800',
                color: circleStats.totalYouOwe > 0n ? rose : textPrimary,
                fontVariant: ['tabular-nums'],
              }}
              numberOfLines={1}
            >
              {formatPaise(circleStats.totalYouOwe.toString(), { currencySymbol: sym })}
            </Text>
          </View>
          <View
            style={{
              flex: 0.78,
              paddingLeft: 10,
              borderLeftWidth: StyleSheet.hairlineWidth,
              borderLeftColor: hairline,
              gap: 2,
            }}
          >
            <Text style={{ fontSize: 11, fontWeight: '600', color: textMuted }}>Settled</Text>
            <Text
              style={{
                fontSize: 15.5,
                fontWeight: '800',
                color: textPrimary,
                fontVariant: ['tabular-nums'],
              }}
              numberOfLines={1}
            >
              {circleStats.settledCount}
              <Text style={{ fontSize: 12, fontWeight: '600', color: textMuted }}>
                /{rawConnections.length}
              </Text>
            </Text>
          </View>
        </View>

        {circleStats.otherCurrenciesCount > 0 ? (
          <Text style={{ fontSize: 11, color: textMuted }}>
            +{circleStats.otherCurrenciesCount} other{' '}
            {circleStats.otherCurrenciesCount === 1 ? 'currency' : 'currencies'} across friends
          </Text>
        ) : null}
      </View>

      {/* 2. Search Pill + Compact Filter Chips */}
      {rawConnections.length > 0 ? (
        <View style={{ gap: 10 }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              height: 44,
              paddingHorizontal: 15,
              borderRadius: 999,
              backgroundColor: cardBg,
              borderWidth: 1,
              borderColor: searchFocused ? accent : cardBorder,
              gap: 9,
            }}
          >
            <AppIcon name="Search" size={16} color={searchFocused ? accent : textMuted} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              placeholder="Search name, @username, or group"
              placeholderTextColor={isDark ? 'rgba(255,255,255,0.42)' : '#8E99A9'}
              style={{ flex: 1, fontSize: 13.5, color: textPrimary, paddingVertical: 0 }}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
            />
            {search.length > 0 ? (
              <TouchableOpacity
                delayPressIn={0}
                onPress={() => setSearch('')}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityLabel="Clear search"
              >
                <AppIcon name="X" size={15} color={textMuted} />
              </TouchableOpacity>
            ) : null}
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 7, paddingRight: 4 }}
          >
            {(
              [
                { key: 'ALL', label: 'All', count: rawConnections.length, dot: null },
                {
                  key: 'OWES_YOU',
                  label: 'Owes you',
                  count: circleStats.owesYouCount,
                  dot: green,
                },
                {
                  key: 'YOU_OWE',
                  label: 'You owe',
                  count: circleStats.youOweCount,
                  dot: rose,
                },
                {
                  key: 'SETTLED',
                  label: 'Settled',
                  count: circleStats.settledCount,
                  dot: null,
                },
              ] as const
            ).map((chip) => {
              const active = filter === chip.key;
              return (
                <TouchableOpacity
                  key={chip.key}
                  testID={`friends-filter-${chip.key}`}
                  delayPressIn={0}
                  activeOpacity={0.8}
                  onPress={() => {
                    if (chip.key === filter) return;
                    listTransition.trigger(() => setFilter(chip.key));
                  }}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 5,
                    paddingHorizontal: 11,
                    paddingVertical: 7,
                    borderRadius: 999,
                    backgroundColor: active
                      ? isDark
                        ? 'rgba(255,157,67,0.16)'
                        : 'rgba(8,72,135,0.10)'
                      : cardBg,
                    borderWidth: 1,
                    borderColor: active ? accent : cardBorder,
                  }}
                >
                  {chip.dot ? (
                    <View
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: 3,
                        backgroundColor: chip.dot,
                      }}
                    />
                  ) : null}
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: active ? '700' : '600',
                      color: active ? (isDark ? '#FFB774' : accent) : textPrimary,
                    }}
                  >
                    {chip.label}
                  </Text>
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '700',
                      color: active ? (isDark ? '#FF9D43' : accent) : textMuted,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {chip.count}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {/* 5. Section Header + Instant Sort Toggle */}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingHorizontal: 2,
              marginTop: 2,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 7 }}>
              <Text
                style={{
                  fontSize: 18,
                  fontWeight: '700',
                  color: textPrimary,
                  letterSpacing: -0.35,
                }}
              >
                Your Friends
              </Text>
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: '600',
                  color: textMuted,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {filteredFriends.length}
              </Text>
            </View>

            <TouchableOpacity
              testID="friends-sort-toggle"
              delayPressIn={0}
              activeOpacity={0.8}
              onPress={() =>
                listTransition.trigger(() =>
                  setSortMode((prev) => (prev === 'BALANCE' ? 'NAME' : 'BALANCE')),
                )
              }
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 999,
                backgroundColor: cardBg,
                borderWidth: 1,
                borderColor: cardBorder,
              }}
            >
              <AppIcon name="ArrowUpDown" size={12} color={textMuted} />
              <Text style={{ fontSize: 11.5, fontWeight: '600', color: textMuted }}>
                {sortMode === 'BALANCE' ? 'By balance' : 'A–Z'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
    </View>
  );

  return (
    <AccountPageSheetModal
      visible={visible}
      onClose={onClose}
      topLabel="FRIENDS"
      title="Friends"
      subtitle={sheetSubtitle}
      closeButtonTestID="friends-close-btn"
      testID="friends-screen-sheet"
    >
      <View style={{ flex: 1 }}>
      {isLoading && rawConnections.length === 0 ? (
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 32 }}
        >
          <FriendsScreenSkeleton />
        </ScrollView>
      ) : isError && rawConnections.length === 0 ? (
        <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
          <GroupsErrorState
            message={error?.message || 'Unable to load friends.'}
            onRetry={() => refetch()}
          />
        </View>
      ) : (
        <FlatList
          data={listTransition.transitioning ? [] : filteredFriends}
          keyExtractor={(item) => item.connection.userId}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={12}
          maxToRenderPerBatch={10}
          windowSize={6}
          removeClippedSubviews={Platform.OS === 'android'}
          contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 96 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              colors={[accent, green]}
              tintColor={accent}
              progressBackgroundColor={isDark ? '#141416' : '#FFFFFF'}
            />
          }
          ListHeaderComponent={headerNode}
          ListEmptyComponent={
            listTransition.transitioning ? (
              <FriendsListSkeleton count={filteredFriends.length || 3} />
            ) : rawConnections.length === 0 ? (
              <View
                testID="friends-empty-state"
                style={{
                  backgroundColor: cardBg,
                  borderRadius: 23,
                  borderWidth: 1,
                  borderColor: cardBorder,
                  paddingVertical: 28,
                  paddingHorizontal: 22,
                  alignItems: 'center',
                  gap: 10,
                }}
              >
                <View
                  style={{
                    width: 54,
                    height: 54,
                    borderRadius: 18,
                    backgroundColor: isDark ? 'rgba(255,157,67,0.14)' : 'rgba(8,72,135,0.09)',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <AppIcon name="Users" size={26} color={accent} />
                </View>
                <Text style={{ fontSize: 17, fontWeight: '800', color: textPrimary }}>
                  Your circle starts here
                </Text>
                <Text
                  style={{
                    fontSize: 13,
                    color: textMuted,
                    textAlign: 'center',
                    lineHeight: 19,
                  }}
                >
                  Find friends from your contacts or scan their Artha QR code to split expenses and track balances.
                </Text>
                <View style={{ flexDirection: 'row', gap: 9, marginTop: 6, width: '100%' }}>
                  <TouchableOpacity
                    delayPressIn={0}
                    activeOpacity={0.78}
                    onPress={onOpenDiscover}
                    style={{
                      flex: 1,
                      paddingVertical: 11,
                      borderRadius: 999,
                      backgroundColor: isDark ? '#000000' : '#EDF3FA',
                      borderWidth: 1,
                      borderColor: isDark ? 'rgba(245, 138, 7, 0.4)' : '#CFE0F2',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexDirection: 'row',
                      gap: 6,
                    }}
                  >
                    <AppIcon
                      name="Users"
                      size={15}
                      color={isDark ? '#F9AB55' : '#084887'}
                    />
                    <Text
                      style={{
                        fontSize: 13.5,
                        fontWeight: '700',
                        color: isDark ? '#F9AB55' : '#084887',
                      }}
                    >
                      Find contacts
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    delayPressIn={0}
                    activeOpacity={0.78}
                    onPress={onOpenQrScanner}
                    style={{
                      flex: 1,
                      paddingVertical: 11,
                      borderRadius: 999,
                      backgroundColor: isDark ? '#000000' : '#FFFFFF',
                      borderWidth: 1,
                      borderColor: isDark ? 'rgba(255, 255, 255, 0.14)' : '#DCE3F0',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexDirection: 'row',
                      gap: 6,
                    }}
                  >
                    <AppIcon name="QrCode" size={15} color={textPrimary} />
                    <Text style={{ fontSize: 13.5, fontWeight: '700', color: textPrimary }}>
                      Scan QR
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <View
                style={{
                  backgroundColor: cardBg,
                  borderRadius: 23,
                  borderWidth: 1,
                  borderColor: cardBorder,
                  paddingVertical: 24,
                  paddingHorizontal: 20,
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <AppIcon name="Search" size={24} color={textMuted} />
                <Text style={{ fontSize: 15.5, fontWeight: '700', color: textPrimary }}>
                  No matching friends
                </Text>
                <Text style={{ fontSize: 12.5, color: textMuted, textAlign: 'center' }}>
                  Try another name, @username, or clear your filter.
                </Text>
                {hasActiveFilter ? (
                  <TouchableOpacity
                    delayPressIn={0}
                    activeOpacity={0.85}
                    onPress={() =>
                      listTransition.trigger(() => {
                        setSearch('');
                        setFilter('ALL');
                      })
                    }
                    style={{
                      marginTop: 4,
                      paddingHorizontal: 14,
                      paddingVertical: 8,
                      borderRadius: 999,
                      backgroundColor: isDark ? 'rgba(255,157,67,0.16)' : 'rgba(8,72,135,0.10)',
                      borderWidth: 1,
                      borderColor: accent,
                    }}
                  >
                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: accent }}>
                      Reset filters
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            )
          }
          renderItem={({ item, index }) => {
            const isFirst = index === 0;
            const isLast = index === filteredFriends.length - 1;
            const metaParts: string[] = [];
            if (item.connection.username) metaParts.push(`@${item.connection.username}`);
            if (item.sharedContextLabel) metaParts.push(item.sharedContextLabel);
            else if (!item.connection.username) {
              metaParts.push(formatConnectedSince(item.connection.connectedAt));
            }
            const metaLine = metaParts.join(' · ');
            const rowColor =
              item.status === 'OWES_YOU' ? green : item.status === 'YOU_OWE' ? rose : textMuted;
            const rowSym = getCurrencySymbol(item.primaryCurrency);

            return (
              <TouchableOpacity
                testID={`friend-row-${item.connection.userId}`}
                delayPressIn={0}
                activeOpacity={0.78}
                onPress={() => onSelectFriend(item.connection.userId)}
                style={{
                  backgroundColor: cardBg,
                  borderLeftWidth: 1,
                  borderRightWidth: 1,
                  borderColor: cardBorder,
                  paddingHorizontal: 16,
                  ...(isFirst
                    ? {
                        borderTopWidth: 1,
                        borderTopLeftRadius: 23,
                        borderTopRightRadius: 23,
                      }
                    : {}),
                  ...(isLast
                    ? {
                        borderBottomWidth: 1,
                        borderBottomLeftRadius: 23,
                        borderBottomRightRadius: 23,
                      }
                    : {}),
                }}
              >
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                    paddingVertical: 13,
                    ...(isFirst
                      ? {}
                      : {
                          borderTopWidth: StyleSheet.hairlineWidth,
                          borderTopColor: hairline,
                        }),
                  }}
                >
                  <View style={{ position: 'relative' }}>
                    <Avatar
                      name={item.connection.displayName}
                      avatarUrl={item.connection.avatarUrl}
                      size={44}
                    />
                    {item.status !== 'SETTLED' ? (
                      <View
                        style={{
                          position: 'absolute',
                          bottom: -1,
                          right: -1,
                          width: 12,
                          height: 12,
                          borderRadius: 6,
                          backgroundColor: rowColor,
                          borderWidth: 2,
                          borderColor: cardBg,
                        }}
                      />
                    ) : null}
                  </View>

                  <View style={{ flex: 1, gap: 3, minWidth: 0 }}>
                    <Text
                      style={{
                        fontSize: 15,
                        fontWeight: '700',
                        color: textPrimary,
                        letterSpacing: -0.2,
                      }}
                      numberOfLines={1}
                    >
                      {item.connection.displayName}
                    </Text>
                    <Text style={{ fontSize: 12, color: textMuted }} numberOfLines={1}>
                      {metaLine}
                    </Text>
                  </View>

                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    {item.status === 'SETTLED' ? (
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 4,
                          paddingHorizontal: 8,
                          paddingVertical: 4,
                          borderRadius: 999,
                          backgroundColor: isDark
                            ? 'rgba(255,255,255,0.06)'
                            : '#F1F5FA',
                        }}
                      >
                        <AppIcon name="CheckCircle2" size={11} color={textMuted} />
                        <Text style={{ fontSize: 11, fontWeight: '600', color: textMuted }}>
                          Settled
                        </Text>
                      </View>
                    ) : (
                      <View style={{ alignItems: 'flex-end', gap: 1 }}>
                        <Text style={{ fontSize: 10.5, fontWeight: '600', color: rowColor }}>
                          {item.status === 'OWES_YOU' ? 'Owes you' : 'You owe'}
                        </Text>
                        <Text
                          style={{
                            fontSize: 14.5,
                            fontWeight: '800',
                            color: rowColor,
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          {formatPaise(item.absNetMinor.toString(), { currencySymbol: rowSym })}
                        </Text>
                        {item.otherCurrencies.length > 0 ? (
                          <Text style={{ fontSize: 10, color: textMuted }}>
                            +{item.otherCurrencies.join(', ')}
                          </Text>
                        ) : null}
                      </View>
                    )}
                    <AppIcon
                      name="ChevronRight"
                      size={15}
                      color={isDark ? '#71717A' : '#94A3B8'}
                    />
                  </View>
                </View>
              </TouchableOpacity>
            );
          }}
        />
      )}

      {/* Isolated Memoized Radial Floating Action Button (zero parent re-renders) */}
      {!(isLoading && rawConnections.length === 0) ? (
        <FriendsRadialFab
          visible={visible}
          isDark={isDark}
          incomingCount={incomingCount}
          onOpenRequests={onOpenRequests}
          onOpenDiscover={onOpenDiscover}
          onOpenQrScanner={onOpenQrScanner}
        />
      ) : null}
      </View>
    </AccountPageSheetModal>
  );
};

// ---------------------------------------------------------------------------
// 2. Discover People Modal (Debounced Search, Recent Searches, QR Link)
// ---------------------------------------------------------------------------

interface DiscoverPeopleModalProps {
  visible: boolean;
  onClose: () => void;
  onOpenUserProfile: (userId: string) => void;
}

interface DeviceContactItem {
  recordID: string;
  displayName: string;
  phone: string | null;
  email: string | null;
  avatarUrl: string | null;
}

export const DiscoverPeopleModal: React.FC<DiscoverPeopleModalProps> = ({
  visible,
  onClose,
  onOpenUserProfile,
}) => {
  const { colors: c, isDark } = useTheme();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const {user:viewer}=useAuth();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PublicUserSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  // Device Contacts state
  const [contacts, setContacts] = useState<DeviceContactItem[]>([]);
  const contactRun = useRef(0);
  const [checkedNumbers, setCheckedNumbers] = useState<Set<string>>(new Set());
  const matchNumbers = async (items: DeviceContactItem[]) => {
    const generation = contactRun.current;
    setContactsLoading(true);
    try {
      const matches = await socialApi.matchContacts(
        items.map(item => ({ contactId: item.recordID, phones: [item.phone!] })),
      );
      if (generation !== contactRun.current) return;
      setMatchedByContactId(previous => {
        const updated = { ...previous };
        for (const item of items) delete updated[item.recordID];
        return { ...updated, ...matches };
      });
      setCheckedNumbers(previous => new Set([...previous, ...items.map(item => item.recordID)]));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Please try again.', 'Contact matching');
    } finally {
      if (generation === contactRun.current) setContactsLoading(false);
    }
  };
  const [contactsLoading, setContactsLoading] = useState(false);
  const [contactsPermission, setContactsPermission] = useState<'unknown' | 'granted' | 'denied' | 'blocked'>('unknown');
  const [contactBusyId, setContactBusyId] = useState<string | null>(null);
  const [matchedByContactId, setMatchedByContactId] = useState<Record<string, PublicUserSummary>>({});
  const abortRef = useRef<AbortController | null>(null);

  const loadDeviceContacts = useCallback(async () => {
    const generation = ++contactRun.current;
    setContactsLoading(true);
    try {
      let granted = true;
      let blocked = false;
      if (Platform.OS === 'android') {
        const already = await PermissionsAndroid.check(
          PermissionsAndroid.PERMISSIONS.READ_CONTACTS,
        );
        if (already) {
          granted = true;
        } else {
          const res = await PermissionsAndroid.request(
            PermissionsAndroid.PERMISSIONS.READ_CONTACTS,
          );
          granted = res === PermissionsAndroid.RESULTS.GRANTED;
          blocked = res === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN;
        }
      } else {
        const Contacts = require('react-native-contacts');
        const perm = await (Contacts.default ?? Contacts).requestPermission();
        granted = perm === 'authorized'||perm==='limited';
        blocked = perm === 'denied';
      }

      if (generation !== contactRun.current) return;
      if (!granted) {
        setContactsPermission(blocked ? 'blocked' : 'denied');
        setContacts([]);
        return;
      }

      setContactsPermission('granted');
      const ContactsMod = require('react-native-contacts');
      const Contacts = ContactsMod.default ?? ContactsMod;
      const rawList = await Contacts.getAllWithoutPhotos();
      if (generation !== contactRun.current) return;
      const normalized: DeviceContactItem[] = (Array.isArray(rawList) ? rawList : [])
        .map((ct: any) => {
          const name =
            ct.displayName?.trim() ||
            [ct.givenName, ct.familyName].filter(Boolean).join(' ').trim();
          const phones = (ct.phoneNumbers ?? [])
            .map((p: any) => p?.number?.trim())
            .filter(Boolean) as string[];
          const emails = (ct.emailAddresses ?? [])
            .map((e: any) => e?.email?.trim())
            .filter(Boolean) as string[];
          const phone = phones[0] || null;
          const email = emails[0] || null;
          return {
            recordID: String(ct.recordID || `${name}-${phone || email}`),
            displayName: name || phone || email || 'Unknown',
            phone,
            email,
            phones,
            emails,
            avatarUrl: ct.hasThumbnail && ct.thumbnailPath ? ct.thumbnailPath : null,
          };
        })
        .filter((ct) => ct.phone || ct.email)
        .sort((a, b) => a.displayName.localeCompare(b.displayName));

      const unique=new Map<string,DeviceContactItem>();
      for(const contact of normalized){
        for(const raw of (contact as DeviceContactItem & {phones:string[]}).phones){
          const phone=normalizePhoneE164(raw);
          if(phone&&phone!==normalizePhoneE164(viewer?.phoneNumber)&&!unique.has(phone))unique.set(phone,{...contact,recordID:String(unique.size),phone});
        }
      }
      const local=[...unique.values()];
      setContacts(local);
      setMatchedByContactId({});
      setCheckedNumbers(new Set());
      setContactsLoading(false);

      // Automatically check which contacts are already on Artha in the background so rows show Connect vs Invite directly.
      const batchSize = 100;
      for (let i = 0; i < local.length; i += batchSize) {
        if (generation !== contactRun.current) return;
        const batch = local.slice(i, i + batchSize).filter(ct => Boolean(ct.phone));
        if (batch.length === 0) continue;
        try {
          const matches = await socialApi.matchContacts(
            batch.map(ct => ({ contactId: ct.recordID, phones: [ct.phone!] })),
          );
          if (generation !== contactRun.current) return;
          setMatchedByContactId(prev => ({ ...prev, ...matches }));
          setCheckedNumbers(prev => new Set([...prev, ...batch.map(ct => ct.recordID)]));
        } catch {
          // Non-fatal: unmatched contacts cleanly fall back to Invite.
        }
      }
    } catch {
      if (generation === contactRun.current) setContactsPermission('denied');
    } finally {
      setContactsLoading(false);
    }
  }, [viewer?.phoneNumber]);

  useEffect(() => {
    if (!visible) {
      contactRun.current++;
      setContacts([]);
      setCheckedNumbers(new Set());
      setMatchedByContactId({});
      setContactsPermission('unknown');
      setContactsLoading(false);
      setQuery('');
    } else {
      void loadDeviceContacts();
    }
  }, [visible, loadDeviceContacts]);

  const runSearch = useCallback(async (q: string) => {
    const trimmed = q.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setErrorMsg(null);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setErrorMsg(null);

    try {
      if(/^[+\d ()-]+$/.test(trimmed)){setResults([]);return}
      const res = await socialApi.searchUsers(trimmed, null, 15, controller.signal);
      setResults(res.items);
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      const { message } = describeApiError(err, 'search users');
      setErrorMsg(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => {
      if (contactsPermission === 'granted' && !query.startsWith('@')) {
        abortRef.current?.abort();
        setResults([]);
        setErrorMsg(null);
      } else {
        runSearch(query);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [query, visible, runSearch, contactsPermission]);

  const filteredContacts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (ct) =>
        ct.displayName.toLowerCase().includes(q) ||
        (ct.phone && ct.phone.toLowerCase().includes(q)) ||
        (ct.email && ct.email.toLowerCase().includes(q)),
    );
  }, [contacts, query]);



  const handleContactAction = async (ct: DeviceContactItem) => {
    if (contactBusyId) return;
    const existingMatch = matchedByContactId[ct.recordID];
    if (existingMatch) {
      if(existingMatch.connectionStatus===ConnectionStatus.REQUEST_RECEIVED&&existingMatch.requestId){
        setContactBusyId(ct.recordID);
        try{await socialApi.acceptConnectionRequest(existingMatch.requestId);invalidateAllSocialViews();setMatchedByContactId(prev=>({...prev,[ct.recordID]:{...existingMatch,connectionStatus:ConnectionStatus.CONNECTED}}))}
        catch{toast.error('Refresh contacts and try again.','Could not accept request')}finally{setContactBusyId(null)}
      }else if (existingMatch.connectionStatus === ConnectionStatus.NONE) {
        await handleSendRequest(existingMatch);
        setMatchedByContactId((prev) => ({
          ...prev,
          [ct.recordID]: { ...existingMatch, connectionStatus: ConnectionStatus.REQUEST_SENT },
        }));
      } else {
        onOpenUserProfile(existingMatch.id);
      }
      return;
    }

    setContactBusyId(ct.recordID);
    try {
      const recipientPhoneE164=normalizePhoneE164(ct.phone)??undefined;
      const {invitationUrl}=await paymentRequestsApi.createFriendInvitation(recipientPhoneE164);
      const input={recipientPhoneE164,recipientFirstName:ct.displayName===ct.phone?'there':ct.displayName,invitationUrl};
      if(!(await openFriendInvitation(input)).ok&&recipientPhoneE164)await shareMessage(buildFriendInvitationMessage(input));
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'invite contact');
      toast.error(message, title);
    } finally {
      setContactBusyId(null);
    }
  };

  const handleSendRequest = async (user: PublicUserSummary) => {
    if (busyUserId) return;
    setBusyUserId(user.id);
    try {
      const req = await socialApi.sendConnectionRequest(user.id);
      setResults((prev) =>
        prev.map((u) =>
          u.id === user.id
            ? { ...u, connectionStatus: ConnectionStatus.REQUEST_SENT, requestId: req.id }
            : u,
        ),
      );
      invalidateAllSocialViews();
      toast.success(`Connection request sent to ${user.displayName}.`, 'Request Sent');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'send connection request');
      toast.error(message, title);
    } finally {
      setBusyUserId(null);
    }
  };

  const handleCancelRequest = async (user: PublicUserSummary) => {
    if (!user.requestId || busyUserId) return;
    setBusyUserId(user.id);
    try {
      await socialApi.cancelConnectionRequest(user.requestId);
      setResults((prev) =>
        prev.map((u) =>
          u.id === user.id
            ? { ...u, connectionStatus: ConnectionStatus.NONE, requestId: null }
            : u,
        ),
      );
      invalidateAllSocialViews();
      toast.info('Connection request cancelled.', 'Cancelled');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'cancel request');
      toast.error(message, title);
    } finally {
      setBusyUserId(null);
    }
  };

  const renderConnectionAction = (item: PublicUserSummary) => {
    const isBusy = busyUserId === item.id;
    switch (item.connectionStatus) {
      case ConnectionStatus.CONNECTED:
        return (
          <View
            style={{
              paddingHorizontal: 10,
              paddingVertical: 6,
              borderRadius: 10,
              backgroundColor: c.positiveBg,
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: '700', color: c.positive }}>Connected</Text>
          </View>
        );
      case ConnectionStatus.REQUEST_SENT:
        return (
          <TouchableOpacity
            onPress={() => handleCancelRequest(item)}
            disabled={isBusy}
            style={{
              paddingHorizontal: 12,
              paddingVertical: 7,
              borderRadius: 10,
              backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
            }}
            delayPressIn={0}
          >
            <Text style={{ fontSize: 12, fontWeight: '600', color: c.textMuted }}>
              {isBusy ? '...' : 'Requested'}
            </Text>
          </TouchableOpacity>
        );
      case ConnectionStatus.REQUEST_RECEIVED:
        return (
          <TouchableOpacity
            onPress={() => onOpenUserProfile(item.id)}
            style={{
              paddingHorizontal: 12,
              paddingVertical: 7,
              borderRadius: 10,
              backgroundColor: c.accent,
            }}
            delayPressIn={0}
          >
            <Text style={{ fontSize: 12, fontWeight: '700', color: c.onAccent }}>Respond</Text>
          </TouchableOpacity>
        );
      case ConnectionStatus.BLOCKED:
        return (
          <Text style={{ fontSize: 12, fontWeight: '600', color: c.textMuted }}>Unavailable</Text>
        );
      default:
        return (
          <TouchableOpacity
            onPress={() => handleSendRequest(item)}
            disabled={isBusy}
            style={{
              paddingHorizontal: 12,
              paddingVertical: 7,
              borderRadius: 10,
              backgroundColor: c.accent,
            }}
            delayPressIn={0}
          >
            <Text style={{ fontSize: 12, fontWeight: '700', color: c.onAccent }}>
              {isBusy ? '...' : 'Connect'}
            </Text>
          </TouchableOpacity>
        );
    }
  };

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="80%" maxHeight="88%">
      <View style={{ flex: 1 }}>
        {/* Sheet Header */}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingHorizontal: 20,
              paddingVertical: 10,
            }}
          >
            <Text style={{ flex: 1, paddingRight: 10, fontSize: 18, fontWeight: '800', color: c.textPrimary }}>
              Find by Contacts
            </Text>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityLabel="Close discover people"
              style={{
                width: 34,
                height: 34,
                borderRadius: 17,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: isDark ? c.midnightCard : c.backgroundSecondary,
              }}
              delayPressIn={0}
            >
              <AppIcon name="X" size={18} color={c.textPrimary} />
            </TouchableOpacity>
          </View>

          <View style={{ padding: 16, gap: 12, flex: 1 }}>
            {/* Search bar at top */}
            <View
              style={[
                s.input,
                {
                  flexDirection: 'row',
                  alignItems: 'center',
                  height: 48,
                  paddingHorizontal: 18,
                  paddingVertical: 0,
                  borderRadius: 999,
                  gap: 10,
                },
              ]}
            >
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Name or mobile number"
                placeholderTextColor={isDark ? 'rgba(255, 255, 255, 0.5)' : '#8E99A9'}
                style={{ flex: 1, fontSize: 14, color: c.textPrimary, paddingVertical: 0 }}
                autoCapitalize="none"
                autoCorrect={false}
              />
              {query.length > 0 ? (
                <TouchableOpacity
                  onPress={() => setQuery('')}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityLabel="Clear search"
                  delayPressIn={0}
                >
                  <AppIcon name="X" size={16} color={isDark ? 'rgba(255, 255, 255, 0.65)' : '#64748B'} />
                </TouchableOpacity>
              ) : (
                <AppIcon name="Search" size={17} color={isDark ? 'rgba(255, 255, 255, 0.6)' : '#7C8798'} />
              )}
            </View>

            {normalizePhoneE164(query)&&<TouchableOpacity style={s.secondaryBtn} onPress={async()=>{try{const {manual}=await socialApi.matchContacts([{contactId:'manual',phones:[query]}]);if(manual)onOpenUserProfile(manual.id);else setContacts([{displayName:query,phone:query,email:null,recordID:'manual',avatarUrl:null}])}catch(err){toast.error(err instanceof Error?err.message:'Try again','Find friend')}}}><Text style={s.secondaryBtnText}>Find by number</Text></TouchableOpacity>}
            {contacts[0]?.recordID==='manual'&&<TouchableOpacity style={s.secondaryBtn} onPress={()=>handleContactAction(contacts[0])}><Text style={s.secondaryBtnText}>Invite {contacts[0].phone} via WhatsApp</Text></TouchableOpacity>}
            {/* Artha Search Matches when typing */}
            {query.trim().length >= 2 && (loading || results.length > 0 || errorMsg) ? (
              <View style={{ gap: 8 }}>
                <Text style={s.sectionTitle}>On Artha</Text>
                {loading ? (
                  <GroupsLoadingBlock label="Searching Artha..." />
                ) : errorMsg ? (
                  <GroupsErrorState message={errorMsg} onRetry={() => runSearch(query)} />
                ) : (
                  results.slice(0, 4).map((item) => (
                    <TouchableOpacity
                      key={item.id}
                      onPress={() => onOpenUserProfile(item.id)}
                      activeOpacity={0.85}
                      style={[
                        s.card,
                        {
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: 12,
                        },
                      ]}
                      delayPressIn={0}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                        <Avatar name={item.displayName} avatarUrl={item.avatarUrl} size={38} />
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: 14, fontWeight: '700', color: c.textPrimary }} numberOfLines={1}>
                            {item.displayName}
                          </Text>
                          {item.username ? (
                            <Text style={{ fontSize: 12, color: c.textMuted }} numberOfLines={1}>
                              @{item.username}
                            </Text>
                          ) : null}
                        </View>
                      </View>
                      {renderConnectionAction(item)}
                    </TouchableOpacity>
                  ))
                )}
              </View>
            ) : null}

            {/* Device Contacts List */}
            {contactsLoading ? (
              <View style={{ gap: 10 }}>
                {[0, 1, 2, 3, 4, 5, 6].map((idx) => (
                  <View
                    key={idx}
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
                      <SkeletonBox width={42} height={42} borderRadius={21} />
                      <View style={{ flex: 1, gap: 6 }}>
                        <SkeletonBox width={idx % 2 === 0 ? '58%' : '46%'} height={14} borderRadius={6} />
                        <SkeletonBox width="38%" height={11} borderRadius={5} />
                      </View>
                    </View>
                    <SkeletonBox width={66} height={32} borderRadius={10} />
                  </View>
                ))}
              </View>
            ) : contactsPermission === 'denied' || contactsPermission === 'blocked' ? (
              <GroupsEmptyState
                icon="Users"
                title="Contacts access needed"
                description="Allow Artha to access your contacts so you can add or invite friends."
                actionLabel={contactsPermission === 'blocked' ? 'Open Settings' : 'Allow Contacts'}
                onAction={() => {
                  if (contactsPermission === 'blocked') {
                    Linking.openSettings();
                  } else {
                    loadDeviceContacts();
                  }
                }}
              />
            ) : filteredContacts.length === 0 ? (
              <GroupsEmptyState
                icon="Users"
                title={query ? 'No matching contacts' : 'No contacts found'}
                description={
                  query
                    ? 'Try a different name, phone number, or @username.'
                    : 'Add contacts on this device to find or invite friends.'
                }
              />
            ) : (
              <FlatList
                data={filteredContacts}
                keyExtractor={(item) => item.recordID}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                initialNumToRender={15}
                maxToRenderPerBatch={12}
                windowSize={5}
                removeClippedSubviews={Platform.OS === 'android'}
                contentContainerStyle={{ gap: 10, paddingBottom: 32 }}
                renderItem={({ item }) => {
                  const matched = matchedByContactId[item.recordID];
                  const isAlreadyConnected =
                    matched?.connectionStatus === ConnectionStatus.CONNECTED;
                  const isRequested = matched?.connectionStatus === ConnectionStatus.REQUEST_SENT;
                  const isBusy = contactBusyId === item.recordID;

                  return (
                    <View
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
                        <Avatar name={item.displayName} avatarUrl={item.avatarUrl} size={42} />
                        <View style={{ flex: 1 }}>
                          <Text
                            style={{ fontSize: 15, fontWeight: '700', color: c.textPrimary }}
                            numberOfLines={1}
                          >
                            {item.displayName}
                          </Text>
                          <Text style={{ fontSize: 12, color: c.textMuted }} numberOfLines={1}>
                            {matched?.displayName ? matched.displayName+' · ':''}{item.phone || item.email}
                          </Text>
                        </View>
                      </View>

                      {isAlreadyConnected ? (
                        <View
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 6,
                            borderRadius: 10,
                            backgroundColor: c.positiveBg,
                          }}
                        >
                          <Text style={{ fontSize: 12, fontWeight: '700', color: c.positive }}>
                            Connected
                          </Text>
                        </View>
                      ) : isRequested ? (
                        <View
                          style={{
                            paddingHorizontal: 12,
                            paddingVertical: 7,
                            borderRadius: 10,
                            backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
                          }}
                        >
                          <Text style={{ fontSize: 12, fontWeight: '600', color: c.textMuted }}>
                            Requested
                          </Text>
                        </View>
                      ) : (
                        <TouchableOpacity
                          onPress={() => handleContactAction(item)}
                          disabled={isBusy}
                          activeOpacity={0.85}
                          style={{
                            paddingHorizontal: 14,
                            paddingVertical: 8,
                            borderRadius: 10,
                            backgroundColor: matched ? c.accent : isDark ? c.midnightSubtle : c.surfacePaleBlue,
                            borderWidth: matched ? 0 : 1,
                            borderColor: matched ? 'transparent' : c.accent,
                          }}
                          delayPressIn={0}
                        >
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: '700',
                              color: matched ? c.onAccent : c.accent,
                            }}
                          >
                            {isBusy
                              ? '...'
                              : matched?.connectionStatus === ConnectionStatus.REQUEST_RECEIVED
                              ? 'Accept'
                              : matched
                              ? 'Connect'
                              : 'Invite'}
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  );
                }}
              />
            )}
        </View>
      </View>
    </BottomSheetModal>
  );
};

// ---------------------------------------------------------------------------
// 2b. QR Scanner & How-To Modal (Add Friend via QR Code)
// ---------------------------------------------------------------------------

interface QrScannerModalProps {
  visible: boolean;
  onClose: () => void;
  onOpenUserProfile: (userId: string) => void;
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  visible,
  onClose,
  onOpenUserProfile,
}) => {
  const { colors: c, isDark } = useTheme();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const [qrInput, setQrInput] = useState('');
  const [resolving, setResolving] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [, setCameraPermissionState] = useState<'unknown' | 'granted' | 'denied' | 'blocked'>('unknown');
  const [torchOn, setTorchOn] = useState(false);
  const [cameraUnavailableMsg, setCameraUnavailableMsg] = useState<string | null>(null);
  const [scanSuccessName, setScanSuccessName] = useState<string | null>(null);
  const scanLockRef = useRef(false);
  const scanLineAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) {
      setCameraOpen(false);
      setTorchOn(false);
      setScanSuccessName(null);
      scanLockRef.current = false;
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(scanLineAnim, {
          toValue: 1,
          duration: 1600,
          useNativeDriver: true,
        }),
        Animated.timing(scanLineAnim, {
          toValue: 0,
          duration: 1600,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [visible, scanLineAnim]);

  const resolveAndAddFriend = useCallback(
    async (rawPayload: string) => {
      const trimmed = rawPayload.trim();
      if (!trimmed) return;
      setResolving(true);
      try {
        const resolved = await socialApi.resolveQrPayload(trimmed);
        if (resolved.connectionStatus === ConnectionStatus.CONNECTED) {
          toast.info(`Already connected with ${resolved.displayName}.`, 'Connected');
        } else if (resolved.connectionStatus !== ConnectionStatus.BLOCKED) {
          try {
            const res = await socialApi.sendConnectionRequest(resolved.id, { source: 'QR' });
            invalidateAllSocialViews();
            setScanSuccessName(resolved.displayName);
            toast.success(
              res.autoAccepted
                ? `You and ${resolved.displayName} are now friends!`
                : `Friend request sent to ${resolved.displayName}!`,
              res.autoAccepted ? 'Friend Added' : 'Added via QR',
            );
          } catch {
            // Still open profile if instant connect couldn't complete
          }
        }
        setQrInput('');
        setCameraOpen(false);
        setTimeout(() => {
          onClose();
          onOpenUserProfile(resolved.id);
        }, Platform.OS === 'ios' ? 260 : 120);
      } catch (err: any) {
        if (__DEV__) {
          console.warn('[QR Scan] Failed to resolve payload:', trimmed, err);
        }
        const { title, message } = describeApiError(err, 'resolve QR code');
        toast.error(message, title);
        scanLockRef.current = false;
      } finally {
        setResolving(false);
      }
    },
    [onClose, onOpenUserProfile],
  );

  const handleOpenCamera = async () => {
    setCameraUnavailableMsg(null);
    if (Platform.OS === 'android') {
      try {
        const already = await PermissionsAndroid.check(
          PermissionsAndroid.PERMISSIONS.CAMERA,
        );
        if (!already) {
          const granted = await PermissionsAndroid.request(
            PermissionsAndroid.PERMISSIONS.CAMERA,
          );
          if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
            setCameraPermissionState(
              granted === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN ? 'blocked' : 'denied',
            );
            return;
          }
        }
      } catch {
        setCameraPermissionState('denied');
        return;
      }
    }
    setCameraPermissionState('granted');
    scanLockRef.current = false;
    setCameraOpen(true);
  };

  const handleResolve = async () => {
    const trimmed = qrInput.trim();
    if (!trimmed) {
      toast.error('Paste or enter a QR code link (e.g. artha://u/username).', 'Missing QR');
      return;
    }
    await resolveAndAddFriend(trimmed);
  };

  const renderCameraScanner = () => {
    let CameraComponent: any = null;
    let backCameraType: any = 'back';
    try {
      const kit = require('react-native-camera-kit');
      CameraComponent = kit.Camera;
      backCameraType = kit.CameraType?.Back ?? 'back';
    } catch {
      CameraComponent = null;
    }

    if (!CameraComponent) {
      return (
        <View style={{ padding: 20, alignItems: 'center', gap: 10 }}>
          <AppIcon name="AlertTriangle" size={32} color={c.accent} />
          <Text style={{ fontSize: 13, fontWeight: '600', color: '#FFFFFF', textAlign: 'center' }}>
            {cameraUnavailableMsg ||
              'Camera scanner requires a fresh native app build. You can still paste the QR link or @username below.'}
          </Text>
          <TouchableOpacity
            onPress={() => setCameraOpen(false)}
            style={{
              paddingHorizontal: 14,
              paddingVertical: 8,
              borderRadius: 999,
              backgroundColor: 'rgba(255,255,255,0.14)',
            }}
            delayPressIn={0}
          >
            <Text style={{ fontSize: 12, fontWeight: '700', color: '#FFFFFF' }}>Close</Text>
          </TouchableOpacity>
        </View>
      );
    }

    return (
      <View style={{ width: '100%', height: 270, borderRadius: 18, overflow: 'hidden', position: 'relative' }}>
        <CameraComponent
          style={{ width: '100%', height: '100%' }}
          cameraType={backCameraType}
          scanBarcode={true}
          torchMode={torchOn ? 'on' : 'off'}
          onReadCode={(event: any) => {
            const code = event?.nativeEvent?.codeStringValue;
            if (!code || scanLockRef.current) return;
            scanLockRef.current = true;
            resolveAndAddFriend(code);
          }}
        />

        {/* Animated Scan Overlay */}
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              width: 184,
              height: 184,
              borderRadius: 18,
              borderWidth: 2,
              borderColor: scanSuccessName ? '#4ADE80' : c.accent,
              overflow: 'hidden',
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: scanSuccessName ? 'rgba(16, 185, 129, 0.22)' : 'transparent',
            }}
          >
            {scanSuccessName ? (
              <View style={{ alignItems: 'center', gap: 6 }}>
                <AppIcon name="CheckCircle2" size={36} color="#4ADE80" />
                <Text style={{ fontSize: 13, fontWeight: '800', color: '#FFFFFF' }}>
                  {scanSuccessName}
                </Text>
              </View>
            ) : (
              <Animated.View
                style={{
                  position: 'absolute',
                  left: 8,
                  right: 8,
                  height: 3,
                  borderRadius: 2,
                  backgroundColor: c.accent,
                  transform: [
                    {
                      translateY: scanLineAnim.interpolate({
                        inputRange: [0, 1],
                        outputRange: [-78, 78],
                      }),
                    },
                  ],
                }}
              />
            )}
          </View>
        </View>

        {/* Camera Controls */}
        <View
          style={{
            position: 'absolute',
            top: 10,
            right: 10,
            flexDirection: 'row',
            gap: 8,
          }}
        >
          <TouchableOpacity
            onPress={() => setTorchOn((v) => !v)}
            style={{
              width: 34,
              height: 34,
              borderRadius: 17,
              backgroundColor: torchOn ? '#FFFFFF' : 'rgba(0,0,0,0.55)',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            accessibilityLabel="Toggle flashlight"
            accessibilityState={{ selected: torchOn }}
            delayPressIn={0}
          >
            <AppIcon
              name={torchOn ? 'Flashlight' : 'FlashlightOff'}
              size={16}
              color={torchOn ? '#0F172A' : '#FFFFFF'}
            />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setCameraOpen(false)}
            style={{
              width: 34,
              height: 34,
              borderRadius: 17,
              backgroundColor: 'rgba(0,0,0,0.55)',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            accessibilityLabel="Close camera"
            delayPressIn={0}
          >
            <AppIcon name="X" size={16} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="80%" maxHeight="88%">
      <View style={{ flex: 1 }}>
        {/* Header */}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingHorizontal: 20,
              paddingVertical: 10,
            }}
          >
            <Text style={{ flex: 1, paddingRight: 10, fontSize: 18, fontWeight: '800', color: c.textPrimary }}>
              Scan & Add via QR
            </Text>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              style={{
                width: 34,
                height: 34,
                borderRadius: 17,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: isDark ? c.midnightCard : c.backgroundSecondary,
              }}
              delayPressIn={0}
            >
              <AppIcon name="X" size={18} color={c.textPrimary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ padding: 18, gap: 16, paddingBottom: 36 }}
            keyboardShouldPersistTaps="handled"
          >
            {/* Viewfinder / Tappable Camera QR Box */}
            <View
              style={{
                borderRadius: 20,
                backgroundColor: isDark ? c.navyCardDark : c.navyDeep,
                padding: cameraOpen ? 8 : 22,
                alignItems: 'center',
                justifyContent: 'center',
                gap: 12,
              }}
            >
              {cameraOpen ? (
                renderCameraScanner()
              ) : (
                <TouchableOpacity
                  onPress={handleOpenCamera}
                  activeOpacity={0.85}
                  accessibilityLabel="Tap to open QR camera scanner"
                  style={{ alignItems: 'center', gap: 12, width: '100%' }}
                  delayPressIn={0}
                >
                  <View
                    style={{
                      width: 168,
                      height: 168,
                      borderRadius: 20,
                      borderWidth: 2,
                      borderColor: c.accent,
                      borderStyle: 'dashed',
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: 'rgba(255, 255, 255, 0.05)',
                      overflow: 'hidden',
                    }}
                  >
                    <AppIcon name="QrCode" size={64} color={c.accent} />
                    <Animated.View
                      style={{
                        position: 'absolute',
                        left: 14,
                        right: 14,
                        height: 2.5,
                        borderRadius: 2,
                        backgroundColor: c.accent,
                        opacity: 0.85,
                        transform: [
                          {
                            translateY: scanLineAnim.interpolate({
                              inputRange: [0, 1],
                              outputRange: [-64, 64],
                            }),
                          },
                        ],
                      }}
                    />
                  </View>
                  <TouchableOpacity
                    onPress={handleOpenCamera}
                    activeOpacity={0.85}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      paddingHorizontal: 14,
                      paddingVertical: 7,
                      borderRadius: 999,
                      backgroundColor: c.accent,
                    }}
                    delayPressIn={0}
                  >
                    <AppIcon name="QrCode" size={14} color={c.onAccent} />
                    <Text style={{ fontSize: 12, fontWeight: '800', color: c.onAccent }}>
                      Tap to Scan QR Code
                    </Text>
                  </TouchableOpacity>
                </TouchableOpacity>
              )}
            </View>

            {/* QR Payload Input */}
            <View style={{ gap: 8 }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: c.textPrimary }}>
                QR Code Link or @username
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TextInput
                  value={qrInput}
                  onChangeText={setQrInput}
                  placeholder="artha://u/username or @username"
                  placeholderTextColor={c.textMuted}
                  style={[s.input, { flex: 1 }]}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                <TouchableOpacity
                  onPress={handleResolve}
                  disabled={resolving}
                  activeOpacity={0.85}
                  style={[s.primaryBtn, { paddingHorizontal: 18, borderRadius: 12 }]}
                  delayPressIn={0}
                >
                  <Text style={s.primaryBtnText}>{resolving ? '...' : 'Find'}</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* How to get individual QR guide */}
            <View
              style={[
                s.card,
                {
                  padding: 16,
                  gap: 12,
                  backgroundColor: isDark ? c.midnightCard : c.surfacePaleBlue,
                  borderColor: isDark ? c.border : 'rgba(245, 138, 7, 0.25)',
                },
              ]}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <AppIcon name="QrCode" size={18} color={c.accent} />
                <Text style={{ fontSize: 14, fontWeight: '800', color: c.textPrimary }}>
                  How to get your friend&apos;s QR Code
                </Text>
              </View>

              {[
                {
                  step: '1',
                  text: 'Ask your friend to open the Account tab in Artha.',
                },
                {
                  step: '2',
                  text: 'Have them tap their Profile Photo at the top to open & store their personal Image QR.',
                },
                {
                  step: '3',
                  text: 'Tap Share QR Link on their screen (or scan it) and paste it here to connect.',
                },
              ].map((item) => (
                <View key={item.step} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                  <View
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: 11,
                      backgroundColor: c.accent,
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginTop: 1,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '800', color: c.onAccent }}>
                      {item.step}
                    </Text>
                  </View>
                  <Text style={{ flex: 1, fontSize: 13, color: c.textSecondary, lineHeight: 19 }}>
                    {item.text}
                  </Text>
                </View>
              ))}
            </View>
          </ScrollView>
        </View>
    </BottomSheetModal>
  );
};

// ---------------------------------------------------------------------------
// 3. Connection Requests Modal
// ---------------------------------------------------------------------------

interface ConnectionRequestsModalProps {
  visible: boolean;
  onClose: () => void;
  onOpenUserProfile: (userId: string) => void;
}

export const ConnectionRequestsModal: React.FC<ConnectionRequestsModalProps> = ({
  visible,
  onClose,
  onOpenUserProfile,
}) => {
  const { colors: c, isDark } = useTheme();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const [tab, setTab] = useState<'incoming' | 'outgoing'>('incoming');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [switcherWidth, setSwitcherWidth] = useState(0);
  const slideAnim = useRef(new Animated.Value(0)).current;
  const contentOpacity = useRef(new Animated.Value(1)).current;
  const contentTranslateX = useRef(new Animated.Value(0)).current;
  const { data, isLoading, isError, error, refetch } = useConnectionRequests();

  const handleSwitchTab = useCallback(
    (next: 'incoming' | 'outgoing') => {
      if (next === tab) return;
      const goingRight = next === 'outgoing';
      setTab(next);
      Animated.spring(slideAnim, {
        toValue: goingRight ? 1 : 0,
        tension: 160,
        friction: 18,
        useNativeDriver: true,
      }).start();
      contentOpacity.setValue(0.25);
      contentTranslateX.setValue(goingRight ? 36 : -36);
      Animated.parallel([
        Animated.timing(contentOpacity, {
          toValue: 1,
          duration: 200,
          useNativeDriver: true,
        }),
        Animated.spring(contentTranslateX, {
          toValue: 0,
          tension: 170,
          friction: 20,
          useNativeDriver: true,
        }),
      ]).start();
    },
    [tab, slideAnim, contentOpacity, contentTranslateX],
  );

  const items = tab === 'incoming' ? data?.incoming ?? [] : data?.outgoing ?? [];

  const handleAccept = async (requestId: string, name: string) => {
    setBusyId(requestId);
    try {
      await socialApi.acceptConnectionRequest(requestId);
      invalidateAllSocialViews();
      toast.success(`You are now connected with ${name}!`, 'Connected');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'accept request');
      toast.error(message, title);
    } finally {
      setBusyId(null);
    }
  };

  const handleDecline = async (requestId: string) => {
    setBusyId(requestId);
    try {
      await socialApi.declineConnectionRequest(requestId);
      invalidateAllSocialViews();
      toast.info('Connection request declined.', 'Declined');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'decline request');
      toast.error(message, title);
    } finally {
      setBusyId(null);
    }
  };

  const handleCancel = async (requestId: string) => {
    setBusyId(requestId);
    try {
      await socialApi.cancelConnectionRequest(requestId);
      invalidateAllSocialViews();
      toast.info('Outgoing request cancelled.', 'Cancelled');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'cancel request');
      toast.error(message, title);
    } finally {
      setBusyId(null);
    }
  };

  const incomingCount = data?.incoming?.length ?? 0;
  const outgoingCount = data?.outgoing?.length ?? 0;

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="82%" maxHeight="90%">
      <View style={{ flex: 1 }}>
        <GroupsModalHeader
          title="Friend Requests"
          subtitle={
            tab === 'incoming'
              ? incomingCount > 0
                ? `${incomingCount} pending ${incomingCount === 1 ? 'request' : 'requests'}`
                : 'All caught up'
              : outgoingCount > 0
                ? `${outgoingCount} sent ${outgoingCount === 1 ? 'request' : 'requests'}`
                : 'No outgoing requests'
          }
          onBack={onClose}
        />

        <View style={{ paddingHorizontal: 16, paddingTop: 12, gap: 14, flex: 1 }}>
          {/* Modern Full-Pill Segmented Switcher with Sliding Indicator */}
          <View
            onLayout={(e) => setSwitcherWidth(e.nativeEvent.layout.width)}
            style={{
              flexDirection: 'row',
              backgroundColor: isDark ? '#000000' : '#F3F6FC',
              borderWidth: 1,
              borderColor: isDark ? 'rgba(255, 255, 255, 0.1)' : '#DCE3F0',
              borderRadius: 999,
              padding: 4,
              position: 'relative',
            }}
          >
            {switcherWidth > 8 ? (
              <Animated.View
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  top: 4,
                  bottom: 4,
                  left: 4,
                  width: (switcherWidth - 10) / 2,
                  borderRadius: 999,
                  backgroundColor: isDark
                    ? 'rgba(255, 255, 255, 0.14)'
                    : '#FFFFFF',
                  borderWidth: 1,
                  borderColor: isDark
                    ? 'rgba(255, 255, 255, 0.18)'
                    : '#E2E8F0',
                  transform: [
                    {
                      translateX: slideAnim.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0, (switcherWidth - 10) / 2],
                      }),
                    },
                  ],
                }}
              />
            ) : null}

            {(['incoming', 'outgoing'] as const).map((t) => {
              const active = tab === t;
              const count = t === 'incoming' ? incomingCount : outgoingCount;
              return (
                <TouchableOpacity
                  key={t}
                  onPress={() => handleSwitchTab(t)}
                  activeOpacity={0.85}
                  style={{
                    flex: 1,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    paddingVertical: 10,
                    borderRadius: 999,
                  }}
                  delayPressIn={0}
                >
                  <Text
                    style={{
                      fontWeight: active ? '800' : '600',
                      fontSize: 13.5,
                      color: active
                        ? isDark
                          ? '#FFFFFF'
                          : '#0F172A'
                        : isDark
                          ? 'rgba(255, 255, 255, 0.52)'
                          : '#64748B',
                    }}
                  >
                    {t === 'incoming' ? 'Requests' : 'Sent'}
                  </Text>
                  {count > 0 ? (
                    <View
                      style={{
                        minWidth: 20,
                        height: 20,
                        borderRadius: 10,
                        paddingHorizontal: 6,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor:
                          t === 'incoming'
                            ? '#EF4444'
                            : isDark
                              ? 'rgba(255, 255, 255, 0.16)'
                              : '#E2E8F0',
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: '800',
                          color:
                            t === 'incoming'
                              ? '#FFFFFF'
                              : isDark
                                ? '#FFFFFF'
                                : '#334155',
                        }}
                      >
                        {count > 99 ? '99+' : count}
                      </Text>
                    </View>
                  ) : null}
                </TouchableOpacity>
              );
            })}
          </View>

          <Animated.View
            style={{
              flex: 1,
              opacity: contentOpacity,
              transform: [{ translateX: contentTranslateX }],
            }}
          >
          {isLoading ? (
            <GroupsLoadingBlock label="Loading requests..." />
          ) : isError ? (
            <GroupsErrorState
              message={error?.message || 'Could not load friend requests.'}
              onRetry={() => refetch()}
            />
          ) : items.length === 0 ? (
            <GroupsEmptyState
              icon="UserCheck"
              title={tab === 'incoming' ? 'No friend requests' : 'No sent requests'}
              description={
                tab === 'incoming'
                  ? 'When someone sends you a friend request, it will appear here.'
                  : 'Requests you send to others will appear here until accepted or declined.'
              }
            />
          ) : (
            <FlatList
              data={items}
              keyExtractor={(item) => item.id}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ gap: 12, paddingBottom: 32 }}
              refreshControl={
                <RefreshControl
                  refreshing={isLoading}
                  onRefresh={() => { refetch(); }}
                  tintColor={isDark ? '#FFFFFF' : '#4F46E5'}
                  colors={['#4F46E5']}
                  progressBackgroundColor={isDark ? '#000000' : '#FFFFFF'}
                />
              }
              renderItem={({ item }) => {
                const person = tab === 'incoming' ? item.fromUser : item.toUser;
                if (!person) return null;
                const isBusy = busyId === item.id;
                return (
                  <View
                    style={{
                      backgroundColor: isDark ? '#000000' : '#F3F6FC',
                      borderWidth: 1,
                      borderColor: isDark ? 'rgba(255, 255, 255, 0.1)' : '#DCE3F0',
                      borderRadius: 22,
                      padding: 14,
                      gap: 12,
                    }}
                  >
                    <TouchableOpacity
                      onPress={() => onOpenUserProfile(person.id)}
                      activeOpacity={0.8}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}
                      delayPressIn={0}
                    >
                      <Avatar name={person.displayName} avatarUrl={person.avatarUrl} size={48} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text
                          style={{
                            fontSize: 15.5,
                            fontWeight: '800',
                            color: isDark ? '#FFFFFF' : '#0F172A',
                            letterSpacing: -0.2,
                          }}
                          numberOfLines={1}
                        >
                          {person.displayName}
                        </Text>
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: '500',
                            color: isDark ? 'rgba(255, 255, 255, 0.56)' : '#64748B',
                          }}
                          numberOfLines={1}
                        >
                          {person.username ? `@${person.username}` : 'Artha member'}
                        </Text>
                      </View>
                      <AppIcon
                        name="ChevronRight"
                        size={17}
                        color={isDark ? 'rgba(255, 255, 255, 0.35)' : '#94A3B8'}
                      />
                    </TouchableOpacity>

                    {tab === 'incoming' ? (
                      <View style={{ flexDirection: 'row', gap: 10 }}>
                        <TouchableOpacity
                          onPress={() => handleAccept(item.id, person.displayName)}
                          disabled={isBusy}
                          activeOpacity={0.84}
                          style={{
                            flex: 1,
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 6,
                            paddingVertical: 11,
                            borderRadius: 999,
                            backgroundColor: isDark ? 'rgba(74, 222, 128, 0.16)' : '#E8F7F0',
                            borderWidth: 1,
                            borderColor: isDark ? 'rgba(74, 222, 128, 0.38)' : '#BFE8D6',
                          }}
                          delayPressIn={0}
                        >
                          {isBusy ? (
                            <ActivityIndicator size="small" color={isDark ? '#4ADE80' : '#059669'} />
                          ) : (
                            <>
                              <AppIcon
                                name="Check"
                                size={15}
                                color={isDark ? '#4ADE80' : '#059669'}
                                strokeWidth={2.6}
                              />
                              <Text
                                style={{
                                  fontSize: 13.5,
                                  fontWeight: '800',
                                  color: isDark ? '#4ADE80' : '#065F46',
                                }}
                              >
                                Accept
                              </Text>
                            </>
                          )}
                        </TouchableOpacity>

                        <TouchableOpacity
                          onPress={() => handleDecline(item.id)}
                          disabled={isBusy}
                          activeOpacity={0.84}
                          style={{
                            flex: 1,
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 6,
                            paddingVertical: 11,
                            borderRadius: 999,
                            backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : '#FFFFFF',
                            borderWidth: 1,
                            borderColor: isDark ? 'rgba(255, 255, 255, 0.14)' : '#DCE3F0',
                          }}
                          delayPressIn={0}
                        >
                          <AppIcon
                            name="X"
                            size={15}
                            color={isDark ? 'rgba(255, 255, 255, 0.78)' : '#475569'}
                            strokeWidth={2.4}
                          />
                          <Text
                            style={{
                              fontSize: 13.5,
                              fontWeight: '700',
                              color: isDark ? 'rgba(255, 255, 255, 0.85)' : '#334155',
                            }}
                          >
                            Decline
                          </Text>
                        </TouchableOpacity>
                      </View>
                    ) : (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 5,
                            paddingHorizontal: 12,
                            paddingVertical: 7,
                            borderRadius: 999,
                            backgroundColor: isDark ? 'rgba(251, 191, 36, 0.14)' : '#FEF3C7',
                            borderWidth: 1,
                            borderColor: isDark ? 'rgba(251, 191, 36, 0.32)' : '#FDE68A',
                          }}
                        >
                          <AppIcon
                            name="Clock"
                            size={13}
                            color={isDark ? '#FBBF24' : '#B45309'}
                          />
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: '700',
                              color: isDark ? '#FBBF24' : '#92400E',
                            }}
                          >
                            Pending
                          </Text>
                        </View>
                        <TouchableOpacity
                          onPress={() => handleCancel(item.id)}
                          disabled={isBusy}
                          activeOpacity={0.84}
                          style={{
                            flex: 1,
                            alignItems: 'center',
                            justifyContent: 'center',
                            paddingVertical: 9,
                            borderRadius: 999,
                            backgroundColor: isDark ? 'rgba(248, 113, 113, 0.12)' : '#FEF2F2',
                            borderWidth: 1,
                            borderColor: isDark ? 'rgba(248, 113, 113, 0.32)' : '#FECACA',
                          }}
                          delayPressIn={0}
                        >
                          {isBusy ? (
                            <ActivityIndicator size="small" color={isDark ? '#FCA5A5' : '#DC2626'} />
                          ) : (
                            <Text
                              style={{
                                fontSize: 13,
                                fontWeight: '700',
                                color: isDark ? '#FCA5A5' : '#B91C1C',
                              }}
                            >
                              Cancel Request
                            </Text>
                          )}
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                );
              }}
            />
          )}
          </Animated.View>
        </View>
      </View>
    </BottomSheetModal>
  );
};

// ---------------------------------------------------------------------------
// 4. Public User Profile Modal
// ---------------------------------------------------------------------------

interface UserProfileModalProps {
  visible: boolean;
  userId: string | null;
  onClose: () => void;
  onOpenFriendDetail: (userId: string) => void;
}

export const UserProfileModal: React.FC<UserProfileModalProps> = ({
  visible,
  userId,
  onClose,
  onOpenFriendDetail,
}) => {
  const { colors: c, isDark } = useTheme();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const [profile, setProfile] = useState<PublicUserProfile | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const p = await socialApi.getUserProfile(userId);
      setProfile(p);
    } catch (err: any) {
      setErrorMsg(describeApiError(err, 'load user profile').message);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (visible && userId) {
      load();
    }
  }, [visible, userId, load]);

  const handleAction = async (action: 'connect' | 'accept' | 'decline' | 'cancel' | 'remove' | 'block' | 'unblock') => {
    if (!profile || busy) return;
    if (action === 'block') {
      const ok = await alert.confirm({
        title: `Block ${profile.displayName}?`,
        message: 'Blocking removes any connection and prevents future connection requests.',
        confirmText: 'Block',
        cancelText: 'Cancel',
        type: 'danger',
      });
      if (!ok) return;
    }
    if (action === 'remove') {
      const ok = await alert.confirm({
        title: `Remove ${profile.displayName}?`,
        message: 'You will no longer be connected, though existing shared group expenses remain.',
        confirmText: 'Remove',
        cancelText: 'Cancel',
        type: 'danger',
      });
      if (!ok) return;
    }

    setBusy(true);
    try {
      if (action === 'connect') await socialApi.sendConnectionRequest(profile.id);
      else if (action === 'accept' && profile.requestId)
        await socialApi.acceptConnectionRequest(profile.requestId);
      else if (action === 'decline' && profile.requestId)
        await socialApi.declineConnectionRequest(profile.requestId);
      else if (action === 'cancel' && profile.requestId)
        await socialApi.cancelConnectionRequest(profile.requestId);
      else if (action === 'remove') await socialApi.removeConnection(profile.id);
      else if (action === 'block') await socialApi.blockUser(profile.id);
      else if (action === 'unblock') await socialApi.unblockUser(profile.id);

      invalidateAllSocialViews();
      await load();
      toast.success('Updated connection status.', 'Done');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'update connection');
      toast.error(message, title);
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheetModal visible={visible} onClose={onClose} maxHeight="88%">
      <View style={{ maxHeight: '100%' }}>
        <GroupsModalHeader
          title="Profile"
          onBack={onClose}
          rightElement={
            profile?.shareUrl ? (
              <TouchableOpacity
                onPress={() =>
                  Share.share({
                    message: `Connect with ${profile.displayName} on Artha: ${profile.shareUrl}`,
                  })
                }
                accessibilityLabel="Share profile"
                style={{ padding: 8 }}
                delayPressIn={0}
              >
                <AppIcon name="Share2" size={18} color={c.textPrimary} />
              </TouchableOpacity>
            ) : null
          }
        />

        <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
          {loading ? (
            <GroupsLoadingBlock variant="profile" />
          ) : errorMsg ? (
            <GroupsErrorState message={errorMsg} onRetry={load} />
          ) : profile ? (
            <>
              <View style={[s.card, { alignItems: 'center', gap: 10, paddingVertical: 24 }]}>
                <Avatar name={profile.displayName} avatarUrl={profile.avatarUrl} size={72} />
                <Text style={{ fontSize: 20, fontWeight: '800', color: c.textPrimary }}>
                  {profile.displayName}
                </Text>
                {profile.username ? (
                  <Text style={{ fontSize: 14, color: c.accent, fontWeight: '600' }}>
                    @{profile.username}
                  </Text>
                ) : null}
                <Text style={{ fontSize: 12, color: c.textMuted }}>
                  {profile.mutualGroupsCount} mutual{' '}
                  {profile.mutualGroupsCount === 1 ? 'group' : 'groups'}
                </Text>
              </View>

              {profile.connectionStatus === ConnectionStatus.CONNECTED ? (
                <View style={{ gap: 10 }}>
                  <TouchableOpacity
                    onPress={() => {
                      onClose();
                      onOpenFriendDetail(profile.id);
                    }}
                    style={s.primaryBtn}
                    delayPressIn={0}
                  >
                    <AppIcon name="Wallet" size={18} color={c.onAccent} />
                    <Text style={s.primaryBtnText}>View Shared Balances</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => handleAction('remove')}
                    disabled={busy}
                    style={s.secondaryBtn}
                    delayPressIn={0}
                  >
                    <AppIcon name="UserX" size={16} color={c.negative} />
                    <Text style={[s.secondaryBtnText, { color: c.negative }]}>
                      Remove Connection
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : profile.connectionStatus === ConnectionStatus.NONE ? (
                <TouchableOpacity
                  onPress={() => handleAction('connect')}
                  disabled={busy}
                  style={s.primaryBtn}
                  delayPressIn={0}
                >
                  <AppIcon name="UserPlus" size={18} color={c.onAccent} />
                  <Text style={s.primaryBtnText}>Send Connection Request</Text>
                </TouchableOpacity>
              ) : profile.connectionStatus === ConnectionStatus.REQUEST_SENT ? (
                <TouchableOpacity
                  onPress={() => handleAction('cancel')}
                  disabled={busy}
                  style={s.secondaryBtn}
                  delayPressIn={0}
                >
                  <Text style={s.secondaryBtnText}>Cancel Connection Request</Text>
                </TouchableOpacity>
              ) : profile.connectionStatus === ConnectionStatus.REQUEST_RECEIVED ? (
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <TouchableOpacity
                    onPress={() => handleAction('accept')}
                    disabled={busy}
                    style={[s.primaryBtn, { flex: 1 }]}
                    delayPressIn={0}
                  >
                    <Text style={s.primaryBtnText}>Accept Request</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => handleAction('decline')}
                    disabled={busy}
                    style={[s.secondaryBtn, { flex: 1 }]}
                    delayPressIn={0}
                  >
                    <Text style={s.secondaryBtnText}>Decline</Text>
                  </TouchableOpacity>
                </View>
              ) : null}

              <TouchableOpacity
                onPress={() =>
                  handleAction(
                    profile.connectionStatus === ConnectionStatus.BLOCKED ? 'unblock' : 'block',
                  )
                }
                disabled={busy}
                style={[s.secondaryBtn, { marginTop: 8 }]}
                delayPressIn={0}
              >
                <AppIcon name="Ban" size={16} color={c.textMuted} />
                <Text style={s.secondaryBtnText}>
                  {profile.connectionStatus === ConnectionStatus.BLOCKED
                    ? 'Unblock User'
                    : 'Block User'}
                </Text>
              </TouchableOpacity>
            </>
          ) : null}
        </ScrollView>
      </View>
    </BottomSheetModal>
  );
};

// ---------------------------------------------------------------------------
// 5. Privacy & Social Settings Modal (@username, QR Share, Discoverability)
// ---------------------------------------------------------------------------

interface PrivacyAndSocialSettingsModalProps {
  visible: boolean;
  onClose: () => void;
}

export const PrivacyAndSocialSettingsModal: React.FC<PrivacyAndSocialSettingsModalProps> = ({
  visible,
  onClose,
}) => {
  const { colors: c, isDark } = useTheme();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const { data: profile, isLoading, isError, error, refetch } = useMySocialProfile();
  const [usernameInput, setUsernameInput] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (profile?.username) {
      setUsernameInput(profile.username);
    }
  }, [profile?.username]);

  const handleSaveUsername = async () => {
    const cleaned = usernameInput.trim().replace(/^@/, '').toLowerCase();
    if (!/^[a-z0-9._]{3,30}$/.test(cleaned)) {
      toast.error(
        'Username must be 3-30 characters using letters, numbers, dots, or underscores.',
        'Invalid Username',
      );
      return;
    }
    setSaving(true);
    try {
      await socialApi.updateMyProfile({ username: cleaned });
      invalidateAllSocialViews();
      toast.success(`Your @${cleaned} handle is saved.`, 'Username Updated');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'update username');
      toast.error(message, title);
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePrivacy = async (key: keyof PrivacySettings, value: boolean | string) => {
    if (!profile) return;
    try {
      await socialApi.updateMyProfile({
        privacySettings: { [key]: value },
      });
      invalidateAllSocialViews();
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'update privacy settings');
      toast.error(message, title);
    }
  };

  return (
    <BottomSheetModal visible={visible} onClose={onClose} maxHeight="88%">
      <View style={{ maxHeight: '100%' }}>
        <GroupsModalHeader
          title="Social & Privacy"
          subtitle="Manage @username, QR sharing & discoverability"
          onBack={onClose}
        />

        <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40 }}>
          {isLoading ? (
            <GroupsLoadingBlock label="Loading social settings..." />
          ) : isError ? (
            <GroupsErrorState
              message={error?.message || 'Failed to load social settings.'}
              onRetry={() => refetch()}
            />
          ) : profile ? (
            <>
              {/* Username & Share Card */}
              <View style={[s.card, { gap: 12 }]}>
                <Text style={s.sectionTitle}>Your Artha Handle</Text>
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                  <TextInput
                    value={usernameInput}
                    onChangeText={setUsernameInput}
                    placeholder="choose_username"
                    placeholderTextColor={c.textMuted}
                    style={[s.input, { flex: 1 }]}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  <TouchableOpacity
                    onPress={handleSaveUsername}
                    disabled={saving}
                    style={[s.primaryBtn, { paddingHorizontal: 16, paddingVertical: 12 }]}
                    delayPressIn={0}
                  >
                    <Text style={s.primaryBtnText}>{saving ? '...' : 'Save'}</Text>
                  </TouchableOpacity>
                </View>

                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingTop: 6,
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderTopColor: c.border,
                  }}
                >
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: c.textPrimary }}>
                      Share Profile & QR Link
                    </Text>
                    <Text style={{ fontSize: 12, color: c.textMuted }} numberOfLines={1}>
                      {profile.shareUrl}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() =>
                      Share.share({
                        message: `Add me on Artha to split expenses: ${profile.shareUrl}`,
                      })
                    }
                    style={[s.secondaryBtn, { paddingVertical: 8, paddingHorizontal: 12 }]}
                    delayPressIn={0}
                  >
                    <AppIcon name="Share2" size={15} color={c.textPrimary} />
                    <Text style={s.secondaryBtnText}>Share</Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Discoverability Toggles */}
              <View style={[s.card, { gap: 14 }]}>
                <Text style={s.sectionTitle}>Discoverability</Text>
                {(
                  [
                    ['discoverableByUsername', 'Findable by @username'],
                    ['discoverableByDisplayName', 'Findable by display name'],
                    ['discoverableByEmail', 'Findable by exact email'],
                    ['allowPaymentReminders', 'Allow payment reminders'],
                  ] as Array<[keyof PrivacySettings, string]>
                ).map(([key, label]) => (
                  <View
                    key={key}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <Text style={{ fontSize: 14, color: c.textPrimary, flex: 1 }}>{label}</Text>
                    <Switch
                      value={Boolean(profile.privacySettings[key])}
                      onValueChange={(val) => handleTogglePrivacy(key, val)}
                      trackColor={{ false: c.border, true: c.accent }}
                    />
                  </View>
                ))}

                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingTop: 6,
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderTopColor: c.border,
                  }}
                >
                  <Text style={{ fontSize: 14, color: c.textPrimary, flex: 1 }}>
                    Allow incoming connection requests
                  </Text>
                  <Switch
                    value={profile.privacySettings.allowConnectionRequests === 'EVERYONE'}
                    onValueChange={(val) =>
                      handleTogglePrivacy('allowConnectionRequests', val ? 'EVERYONE' : 'NOBODY')
                    }
                    trackColor={{ false: c.border, true: c.accent }}
                  />
                </View>
              </View>
            </>
          ) : null}
        </ScrollView>
      </View>
    </BottomSheetModal>
  );
};
