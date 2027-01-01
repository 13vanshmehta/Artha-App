import React, { useState, useCallback, useRef, useMemo, useEffect } from 'react';
import {
  Image,
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  NativeSyntheticEvent,
  NativeScrollEvent,
  Animated,
  useWindowDimensions,
  Platform,
} from 'react-native';
import { transactionMetaLine, transactionQuietBadges } from '../utils/refunds';
import { BottomSheetModal } from '../components/common/BottomSheetModal';
import { AppIcon } from '../components/icons/AppIcon';
import { getCategoryIconConfig } from '../components/icons/categoryIcons';
import { colors } from '../theme/colors';
import { AuthContext } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { OverviewSkeleton } from '../components/common/OverviewSkeleton';
import { InsightsSkeleton } from '../components/common/Skeleton';
import { AccountsModal } from '../components/finance/AccountsModal';
import { TransactionActionMenuModal } from '../components/finance/TransactionActionMenuModal';
import { getAccountEmoji } from '../components/finance/TransactionModal';
import {
  NotificationsModal,
  NotificationItem,
} from './NotificationsModal';
import { HistoryScreen } from './HistoryScreen';
import { notificationService } from '../services/notificationService';
import {
  Account,
  AccountType,
  AnalyticsChartsData,
  HomeDashboardData,
  Transaction,
  TransactionType,
} from '../api/types';
import { homeApi } from '../api/home';
import { analyticsApi } from '../api/analytics';
import { accountsApi } from '../api/accounts';
import { spendGoalApi } from '../api/spendGoal';
import {
  insightsApi,
  InsightsPeriod,
  InsightsResponse,
} from '../api/insights';
import { queryClient } from '../state/queryClient';
import { toast } from '../context/ToastContext';
import { describeApiError } from '../utils/apiErrors';
import { BalanceOverviewCard } from '../components/home/BalanceOverviewCard';
import { SpendGoalModal } from '../components/home/SpendGoalModal';
import { RecentActivityModal } from '../components/home/RecentActivityModal';
import { InsightsView } from '../components/home/InsightsView';
import { QrScannerModal } from '../components/groups/SocialScreens';
import {
  startOfLocalDay,
  toLocalDateKey,
} from '../utils/date';

interface HomeScreenProps {
  userName?: string | null;
  userAvatarUrl?: string | null;
  tabVisitCount?: number;
  expenses?: Transaction[];
  onRefresh?: () => Promise<void> | void;
  onScrollingChange?: (isScrolling: boolean) => void;
  onHorizontalScrollLock?: (locked: boolean) => void;
  onNavigateToTab?: (tab: 'Home' | 'PE Tracker' | 'Groups' | 'Account') => void;
  onOpenAddTransaction?: (type?: TransactionType) => void;
  /** Opens the screen a notification is about. Returns false if it has no destination. */
  onOpenNotificationActivity?: (payload: Record<string, unknown> | undefined) => boolean;
  onEditTransaction?: (transaction: Transaction) => void;
  onOpenCollaborativeSource?: (transaction: Transaction) => void;
  onOpenUserProfile?: (userId: string) => void;
}

type HomeViewMode = 'overview' | 'insights';
type TimeRange = 'week' | 'month' | 'year';

const SWITCHER_WIDTH = 224;
const SWITCHER_PADDING = 3.5;
const SWITCHER_TAB_WIDTH = (SWITCHER_WIDTH - SWITCHER_PADDING * 2) / 2;

/** Whole rupees with Indian digit grouping, e.g. 125000.4 → "1,25,000". */
const formatRupees = (amount: number): string =>
  Math.round(amount).toLocaleString('en-IN', { maximumFractionDigits: 0 });

export const HomeScreen: React.FC<HomeScreenProps> = React.memo(({
  userName,
  userAvatarUrl: _userAvatarUrl,
  tabVisitCount = 0,
  expenses: _expensesProp,
  onRefresh,
  onScrollingChange,
  onHorizontalScrollLock,
  onNavigateToTab,
  onOpenAddTransaction,
  onOpenNotificationActivity,
  onEditTransaction,
  onOpenCollaborativeSource,
  onOpenUserProfile,
}) => {
  const authContext = React.useContext(AuthContext);
  const isPhoneUnverified = Boolean(
    authContext?.user &&
      !authContext.user.phoneVerified &&
      !authContext.user.phoneVerifiedAt,
  );
  // Header photo: the signed-in user's avatar (initial if none or it fails to load).
  const headerAvatarUrl = _userAvatarUrl || authContext?.user?.avatarUrl || null;
  const [avatarFailed, setAvatarFailed] = useState(false);
  useEffect(() => setAvatarFailed(false), [headerAvatarUrl]);
  const { isDark, colors: themeColors } = useTheme();
  const styles = useMemo(() => createStyles(themeColors, isDark), [themeColors, isDark]);

  const [viewMode, setViewMode] = useState<HomeViewMode>('overview');
  const [pageHeights, setPageHeights] = useState<{ overview?: number; insights?: number }>({});
  const [timeRange, setTimeRange] = useState<TimeRange>('month');
  const todayDate = useMemo(() => startOfLocalDay(), []);
  const minJoinDate = useMemo(() => {
    const rawCreatedAt = authContext?.user?.createdAt;
    if (rawCreatedAt) {
      const parsed = new Date(rawCreatedAt);
      if (!Number.isNaN(parsed.getTime())) {
        const joinedDay = startOfLocalDay(parsed);
        return joinedDay.getTime() <= todayDate.getTime() ? joinedDay : todayDate;
      }
    }
    return todayDate;
  }, [authContext?.user?.createdAt, todayDate]);

  const [insightsAnchorDate, setInsightsAnchorDate] = useState<Date>(() =>
    startOfLocalDay(),
  );
  const [refreshing, setRefreshing] = useState(false);
  const [pullRefreshTick, setPullRefreshTick] = useState(0);
  const [accountsModalVisible, setAccountsModalVisible] = useState(false);
  const [hasOpenedInsights, setHasOpenedInsights] = useState(false);
  const [spendGoalModalVisible, setSpendGoalModalVisible] = useState(false);
  const [qrScannerOpen, setQrScannerOpen] = useState(false);
  const [actionMenuTx, setActionMenuTx] = useState<Transaction | null>(null);
  const [allExpensesModalVisible, setAllExpensesModalVisible] = useState(false);
  const [recentActivityModalVisible, setRecentActivityModalVisible] = useState(false);

  const [accounts, setAccounts] = useState<Account[]>(() => {
    const cached = queryClient.getEntry<Account[]>(['accounts']);
    return Array.isArray(cached?.data) ? cached.data : [];
  });
  const [notifications, setNotifications] = useState<NotificationItem[]>(() =>
    notificationService.getNotifications(),
  );
  const [notificationsModalVisible, setNotificationsModalVisible] = useState(false);

  useEffect(() => {
    const unsubscribe = notificationService.subscribe((updated) => {
      setNotifications(updated);
    });
    return () => {
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (notificationsModalVisible) {
      notificationService.syncFromBackend().catch(() => {});
    }
  }, [notificationsModalVisible]);

  // Real Server State — hydrate synchronously from in-memory / MMKV phone cache
  const [homeData, setHomeData] = useState<HomeDashboardData | null>(() => {
    const cached = queryClient.getEntry<HomeDashboardData>(['home']);
    return cached?.data ?? null;
  });
  const homeDataRef = useRef<HomeDashboardData | null>(homeData);
  useEffect(() => {
    homeDataRef.current = homeData;
  }, [homeData]);
  const [isLoading, setIsLoading] = useState(() => !queryClient.getEntry<HomeDashboardData>(['home']).data);
  const [error, setError] = useState<string | null>(null);

  // Insights data (lazy-loaded only when the user opens Insights, user-scoped & exact-minor)
  const activeUserId = authContext?.user?.id ?? 'anon';
  const [insightsData, setInsightsData] = useState<InsightsResponse | null>(null);
  const [insightsDataKey, setInsightsDataKey] = useState<string | null>(null);
  const [isLoadingInsights, setIsLoadingInsights] = useState(false);
  const [insightsError, setInsightsError] = useState<string | null>(null);
  const insightsReqSeqRef = useRef(0);

  useEffect(() => {
    insightsReqSeqRef.current += 1;
    setInsightsData(null);
    setInsightsDataKey(null);
    setInsightsError(null);
    setIsLoadingInsights(false);
  }, [activeUserId]);

  // Compute clamped period range & label for Insights (Week / Month / Year)
  const insightsPeriodInfo = useMemo(() => {
    const anchor = startOfLocalDay(insightsAnchorDate);
    let rawStart: Date;
    let rawEnd: Date;
    let label: string;
    let canGoPrev = false;
    let canGoNext = false;

    if (timeRange === 'week') {
      const dayOfWeek = (anchor.getDay() + 6) % 7; // Monday = 0
      rawStart = new Date(
        anchor.getFullYear(),
        anchor.getMonth(),
        anchor.getDate() - dayOfWeek,
      );
      rawEnd = new Date(
        rawStart.getFullYear(),
        rawStart.getMonth(),
        rawStart.getDate() + 6,
      );
      const sameMonth =
        rawStart.getMonth() === rawEnd.getMonth() &&
        rawStart.getFullYear() === rawEnd.getFullYear();
      if (sameMonth) {
        const monthYear = rawEnd.toLocaleDateString('en-IN', {
          month: 'short',
          year: 'numeric',
        });
        label = `${rawStart.getDate()} – ${rawEnd.getDate()} ${monthYear}`;
      } else {
        const sLabel = rawStart.toLocaleDateString('en-IN', {
          day: 'numeric',
          month: 'short',
        });
        const eLabel = rawEnd.toLocaleDateString('en-IN', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        });
        label = `${sLabel} – ${eLabel}`;
      }
      canGoPrev = rawStart.getTime() > minJoinDate.getTime();
      canGoNext = rawEnd.getTime() < todayDate.getTime();
    } else if (timeRange === 'month') {
      const y = anchor.getFullYear();
      const m = anchor.getMonth();
      rawStart = new Date(y, m, 1);
      rawEnd = new Date(y, m + 1, 0);
      label = rawStart.toLocaleDateString('en-IN', {
        month: 'long',
        year: 'numeric',
      });
      canGoPrev =
        y > minJoinDate.getFullYear() ||
        (y === minJoinDate.getFullYear() && m > minJoinDate.getMonth());
      canGoNext =
        y < todayDate.getFullYear() ||
        (y === todayDate.getFullYear() && m < todayDate.getMonth());
    } else {
      const y = anchor.getFullYear();
      rawStart = new Date(y, 0, 1);
      rawEnd = new Date(y, 11, 31);
      label = String(y);
      canGoPrev = y > minJoinDate.getFullYear();
      canGoNext = y < todayDate.getFullYear();
    }

    const clampedStart =
      rawStart.getTime() < minJoinDate.getTime() ? minJoinDate : rawStart;
    const clampedEnd =
      rawEnd.getTime() > todayDate.getTime() ? todayDate : rawEnd;
    const effectiveEnd =
      clampedEnd.getTime() < clampedStart.getTime() ? clampedStart : clampedEnd;

    const daysInPeriod = Math.max(
      1,
      Math.round(
        (effectiveEnd.getTime() - clampedStart.getTime()) / (1000 * 60 * 60 * 24),
      ) + 1,
    );

    return {
      startDateKey: toLocalDateKey(clampedStart),
      endDateKey: toLocalDateKey(effectiveEnd),
      label,
      canGoPrev,
      canGoNext,
      daysInPeriod,
    };
  }, [insightsAnchorDate, timeRange, minJoinDate, todayDate]);

  const handlePrevPeriod = useCallback(() => {
    if (!insightsPeriodInfo.canGoPrev) return;
    setInsightsAnchorDate((prev) => {
      if (timeRange === 'week') {
        return new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() - 7);
      }
      if (timeRange === 'month') {
        return new Date(prev.getFullYear(), prev.getMonth() - 1, 1);
      }
      return new Date(prev.getFullYear() - 1, prev.getMonth(), 1);
    });
  }, [insightsPeriodInfo.canGoPrev, timeRange]);

  const handleNextPeriod = useCallback(() => {
    if (!insightsPeriodInfo.canGoNext) return;
    setInsightsAnchorDate((prev) => {
      let next: Date;
      if (timeRange === 'week') {
        next = new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + 7);
      } else if (timeRange === 'month') {
        next = new Date(prev.getFullYear(), prev.getMonth() + 1, 1);
      } else {
        next = new Date(prev.getFullYear() + 1, prev.getMonth(), 1);
      }
      return next.getTime() > todayDate.getTime() ? todayDate : next;
    });
  }, [insightsPeriodInfo.canGoNext, timeRange, todayDate]);

  const unreadCount = useMemo(() => {
    return notifications.filter((n) => !n.read).length;
  }, [notifications]);

  const handleMarkNotificationAsRead = useCallback((id: string) => {
    notificationService.markAsRead(id);
  }, []);

  const handleDeleteNotification = useCallback((id: string) => {
    notificationService.deleteNotification(id);
  }, []);

  const handleMarkAllNotificationsAsRead = useCallback(() => {
    notificationService.markAllAsRead();
  }, []);

  const handleClearAllNotifications = useCallback(() => {
    notificationService.clearAll();
  }, []);

  const { width: windowWidth } = useWindowDimensions();

  // Smooth sliding indicator animation matching BottomTabBar
  const switcherAnim = useRef(
    new Animated.Value(viewMode === 'overview' ? 0 : 1),
  ).current;

  useEffect(() => {
    const target = viewMode === 'overview' ? 0 : 1;
    Animated.spring(switcherAnim, {
      toValue: target,
      damping: 18,
      stiffness: 175,
      mass: 0.75,
      useNativeDriver: true,
    }).start();
  }, [viewMode, switcherAnim]);

  const switcherTranslateX = switcherAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, SWITCHER_TAB_WIDTH],
  });

  // Physical page slide effect matching the top tab bar slider
  const pageSlideTranslateX = switcherAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -windowWidth],
  });

  const scrollViewRef = useRef<React.ElementRef<typeof ScrollView>>(null);
  const lastOffsetY = useRef(0);
  const scrollIdleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showBottomNav = useCallback(() => {
    if (scrollIdleTimer.current) clearTimeout(scrollIdleTimer.current);
    onScrollingChange?.(false);
  }, [onScrollingChange]);

  // Fetch current month's daily net spend series for the main card's spend graph
  const [monthSpendTrend, setMonthSpendTrend] = useState<Array<{ label: string; amount: number }>>(() => {
    const cached = queryClient.getEntry<AnalyticsChartsData>(['home-month-spend']);
    return Array.isArray(cached?.data?.spendingTrend) ? cached.data.spendingTrend : [];
  });

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const isFetchingHomeRef = useRef(false);

  // Load Real Home Data + Accounts Snapshot + Month Spend Series via in-memory & MMKV phone cache
  const loadHome = useCallback(async (isSilent = false, force = false) => {
    if (isFetchingHomeRef.current) return;
    isFetchingHomeRef.current = true;
    const hasCachedData = homeDataRef.current !== null;
    if (!isSilent && !hasCachedData) setIsLoading(true);
    setError(null);
    queryClient
      .fetchQuery<Account[]>(['accounts'], () => accountsApi.getAccounts(), {
        staleTime: 60_000,
        force,
      })
      .then((nextAccounts) => {
        if (isMountedRef.current && Array.isArray(nextAccounts)) setAccounts(nextAccounts);
      })
      .catch(() => {});
    queryClient
      .fetchQuery<AnalyticsChartsData>(
        ['home-month-spend'],
        () => analyticsApi.getCharts({ period: 'THIS_MONTH' }),
        { staleTime: 60_000, force },
      )
      .then((charts) => {
        if (isMountedRef.current && Array.isArray(charts?.spendingTrend)) {
          setMonthSpendTrend(charts.spendingTrend);
        }
      })
      .catch(() => {});
    try {
      const data = await queryClient.fetchQuery<HomeDashboardData>(
        ['home'],
        () => homeApi.getHomeData(),
        { staleTime: 60_000, force },
      );
      if (!isMountedRef.current) return;
      setHomeData(data);
      homeDataRef.current = data;
      setError(null);
    } catch (err: any) {
      if (isMountedRef.current) {
        setError(err?.message || 'Unable to load financial dashboard.');
      }
    } finally {
      isFetchingHomeRef.current = false;
      if (isMountedRef.current) {
        setIsLoading(false);
      }
    }
  }, []);

  // Load verified server-side Insights read model (lazy, period-scoped, race-safe, cached)
  const currentInsightsKey = useMemo(() => {
    const anchorKey = toLocalDateKey(insightsAnchorDate);
    return `${activeUserId}|${timeRange}|${anchorKey}`;
  }, [activeUserId, timeRange, insightsAnchorDate]);

  const loadInsights = useCallback(
    async (force = false) => {
      const period = timeRange.toUpperCase() as InsightsPeriod;
      const anchorKey = toLocalDateKey(insightsAnchorDate);
      const cacheKey = ['ledger-insights', activeUserId, period, anchorKey] as const;
      const reqKey = `${activeUserId}|${timeRange}|${anchorKey}`;
      const requestSeq = ++insightsReqSeqRef.current;

      const cached = queryClient.getEntry<InsightsResponse>(cacheKey);
      if (cached?.data) {
        setInsightsData(cached.data);
        setInsightsDataKey(reqKey);
        setIsLoadingInsights(false);
      } else {
        setIsLoadingInsights(true);
      }
      setInsightsError(null);

      try {
        const result = await queryClient.fetchQuery(
          cacheKey,
          () => insightsApi.getInsights({ period, anchor: anchorKey }),
          { staleTime: 60_000, force },
        );
        if (!isMountedRef.current || requestSeq !== insightsReqSeqRef.current) return;
        setInsightsData(result);
        setInsightsDataKey(reqKey);
        setInsightsError(null);
      } catch (err: any) {
        if (!isMountedRef.current || requestSeq !== insightsReqSeqRef.current) return;
        setInsightsError(err?.message || 'Unable to load insights right now.');
      } finally {
        if (isMountedRef.current && requestSeq === insightsReqSeqRef.current) {
          setIsLoadingInsights(false);
        }
      }
    },
    [activeUserId, timeRange, insightsAnchorDate],
  );

  const viewModeRef = useRef<HomeViewMode>(viewMode);
  useEffect(() => {
    viewModeRef.current = viewMode;
  }, [viewMode]);
  const loadInsightsRef = useRef(loadInsights);
  useEffect(() => {
    loadInsightsRef.current = loadInsights;
  }, [loadInsights]);

  // Only load Home once on mount and on cache invalidations (not on tab/filter switches).
  // Guard with isStale + isFetchingHomeRef so fetchQuery's notifications never recurse.
  useEffect(() => {
    loadHome(false, false);

    const unsubscribeHome = queryClient.subscribe(['home'], () => {
      if (isFetchingHomeRef.current) return;
      const entry = queryClient.getEntry<HomeDashboardData>(['home']);
      if (entry.isStale && entry.status !== 'loading') {
        loadHome(true, true);
      }
    });
    const unsubscribeTx = queryClient.subscribe(['transactions'], () => {
      if (isFetchingHomeRef.current) return;
      const entry = queryClient.getEntry<unknown>(['transactions']);
      if (entry.isStale && entry.status !== 'loading') {
        queryClient.invalidateQueries(['ledger-insights']);
        loadHome(true, true);
        if (viewModeRef.current === 'insights') {
          loadInsightsRef.current(true);
        }
      }
    });
    const unsubscribeAccounts = queryClient.subscribe(['accounts'], () => {
      const entry = queryClient.getEntry<Account[]>(['accounts']);
      if (entry.isStale && entry.status !== 'loading') {
        queryClient.invalidateQueries(['ledger-insights']);
        if (viewModeRef.current === 'insights') {
          loadInsightsRef.current(true);
        }
      }
    });

    return () => {
      unsubscribeHome();
      unsubscribeTx();
      unsubscribeAccounts();
    };
  }, [loadHome]);

  useEffect(() => {
    if (viewMode === 'insights') {
      loadInsights(false);
    }
  }, [viewMode, loadInsights]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    setPullRefreshTick((t) => t + 1);
    showBottomNav();
    try {
      await Promise.allSettled([
        Promise.resolve(onRefresh?.()),
        loadHome(true, true),
        viewMode === 'insights' ? loadInsights(true) : Promise.resolve(),
      ]);
    } finally {
      setRefreshing(false);
    }
  }, [onRefresh, loadHome, loadInsights, viewMode, showBottomNav]);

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
      scrollIdleTimer.current = setTimeout(() => {
        onScrollingChange?.(false);
      }, 350);
    }

    lastOffsetY.current = currentY;
  };

  // Contextual Greeting
  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  }, []);

  const displayName = useMemo(() => {
    const raw = userName ?? authContext?.user?.displayName;
    if (!raw || !raw.trim()) return 'Friend';
    return raw.trim().split(' ')[0];
  }, [userName, authContext?.user?.displayName]);

  // Derived Real Financial Values
  const totalIncome = homeData?.thisMonth?.income ?? 0;
  const totalExpenses = homeData?.thisMonth?.expenses ?? 0;
  const netBalance = homeData?.accountSummary?.totalBalance ?? (totalIncome - totalExpenses);
  const accountCount = homeData?.accountSummary?.accountCount ?? 0;
  const todaySpent = homeData?.today?.spent ?? 0;
  const spendGoalAnalysis = homeData?.spendGoal ?? null;

  const handleSaveSpendGoal = useCallback(
    async (nextGoal: number | null) => {
      try {
        if (nextGoal === null) {
          await spendGoalApi.deleteGoal('INR');
          setHomeData((prev) => {
            if (!prev) return prev;
            const updated = { ...prev, spendGoal: null };
            homeDataRef.current = updated;
            queryClient.setQueryData(['home'], updated);
            return updated;
          });
          toast.success('Monthly spend limit removed.', 'Limit Removed');
        } else {
          const savedGoal = await spendGoalApi.upsertGoal(nextGoal, 'INR');
          setHomeData((prev) => {
            if (!prev) return prev;
            const updated = { ...prev, spendGoal: savedGoal };
            homeDataRef.current = updated;
            queryClient.setQueryData(['home'], updated);
            return updated;
          });
          toast.success(
            `Monthly spend limit set to ₹${Math.round(nextGoal).toLocaleString('en-IN')}.`,
            'Limit Saved',
          );
        }
        queryClient.invalidateQueries(['ledger-insights']);
        if (viewModeRef.current === 'insights') {
          loadInsightsRef.current(true);
        }
      } catch (err: any) {
        const { title, message } = describeApiError(err, 'save your monthly spend limit');
        toast.error(message, title);
        throw err;
      }
    },
    [],
  );
  const elapsedDaysThisMonth = Math.max(1, new Date().getDate());
  const dailyPace = Math.round(totalExpenses / elapsedDaysThisMonth);
  const monthlyNetFlow = totalIncome - totalExpenses;
  const monthlySavingsRate =
    totalIncome > 0 ? Math.round(((totalIncome - totalExpenses) / totalIncome) * 100) : 0;
  const spentOfIncomePercent =
    totalIncome > 0 ? Math.min(100, Math.round((totalExpenses / totalIncome) * 100)) : 0;
  const balanceParts = useMemo(() => {
    const [whole, fraction] = Math.abs(netBalance)
      .toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      .split('.');
    return { sign: netBalance < 0 ? '−' : '', whole, fraction: fraction ?? '00' };
  }, [netBalance]);


  const currentMonthShort = useMemo(() => {
    return new Intl.DateTimeFormat('en-US', { month: 'short' }).format(new Date());
  }, []);

  // Top Category Breakdowns from real backend data
  const categorySummary = useMemo(() => {
    if (homeData?.topCategories && homeData.topCategories.length > 0) {
      return homeData.topCategories.map((c) => ({
        category: c.category,
        amount: c.amount,
        percentage: c.percentage,
        color: c.color,
      }));
    }
    return [];
  }, [homeData?.topCategories]);

  // Recent Activity from real backend data
  const recentTransactions = useMemo(() => {
    return (homeData?.recentTransactions ?? []).slice(0, 5);
  }, [homeData?.recentTransactions]);

  const hasFinancialData =
    (homeData?.accountSummary?.accountCount ?? 0) > 0 ||
    totalIncome > 0 ||
    totalExpenses > 0 ||
    recentTransactions.length > 0;

  const activeInsightsData = insightsDataKey === currentInsightsKey ? insightsData : null;

  return (
    <View style={styles.screen}>
      <ScrollView
        ref={scrollViewRef}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        onScroll={handleScroll}
        scrollEventThrottle={16}
        nestedScrollEnabled={true}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            colors={[isDark ? '#FF9D43' : colors.navyPrimary, isDark ? '#6BDFB9' : '#059669']}
            tintColor={isDark ? '#FF9D43' : colors.navyPrimary}
            progressBackgroundColor={isDark ? '#141416' : '#FFFFFF'}
          />
        }
      >
        {/* ======================================================== */}
        {/* 1. TOP HEADER: GREETING & NOTIFICATION                   */}
        {/* ======================================================== */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <TouchableOpacity
              style={styles.logoCircle}
              delayPressIn={0}
              activeOpacity={0.85}
              onPress={() => onNavigateToTab?.('Account')}
              accessibilityLabel="Your profile"
              testID="home-header-avatar"
            >
              {headerAvatarUrl && !avatarFailed ? (
                <Image
                  source={{ uri: headerAvatarUrl }}
                  style={styles.headerAvatarImage}
                  resizeMode="cover"
                  onError={() => setAvatarFailed(true)}
                />
              ) : (
                <Text style={styles.headerAvatarInitial}>
                  {(displayName.trim()[0] || 'A').toUpperCase()}
                </Text>
              )}
            </TouchableOpacity>

            <View style={styles.greetingBox}>
              <Text style={styles.greetingText}>{greeting}</Text>
              <Text style={styles.userNameText}>{displayName}</Text>
            </View>
          </View>

          <TouchableOpacity
            style={styles.notificationBtn}
            delayPressIn={0}
            activeOpacity={0.8}
            onPress={() => setNotificationsModalVisible(true)}
            accessibilityLabel="Notifications"
          >
            <AppIcon name="Bell" size={20} color={isDark ? '#FFFFFF' : colors.navyPrimary} />
            {unreadCount > 0 && <View style={styles.notificationDot} />}
          </TouchableOpacity>
        </View>

        {/* ======================================================== */}
        {/* 2. TOP VIEW SWITCHER: OVERVIEW | INSIGHTS                */}
        {/* ======================================================== */}
        <View style={styles.topSwitcherWrapper}>
          <View
            style={[
              styles.topSwitcherPill,
              { width: SWITCHER_WIDTH, padding: SWITCHER_PADDING },
            ]}
          >
            {/* Animated Sliding Indicator Pill matching Bottom Navbar */}
            <Animated.View
              style={[
                styles.sliderIndicatorPill,
                {
                  width: SWITCHER_TAB_WIDTH,
                  transform: [{ translateX: switcherTranslateX }],
                },
              ]}
            />

            <TouchableOpacity
              style={[styles.switcherOption, { width: SWITCHER_TAB_WIDTH }]}
              delayPressIn={0}
              onPress={() => setViewMode('overview')}
              activeOpacity={0.8}
              accessibilityRole="tab"
              accessibilityState={{ selected: viewMode === 'overview' }}
            >
              <Text
                style={[
                  styles.switcherOptionText,
                  viewMode === 'overview' && styles.switcherOptionTextActive,
                ]}
              >
                Overview
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.switcherOption, { width: SWITCHER_TAB_WIDTH }]}
              delayPressIn={0}
              onPress={() => {
                setHasOpenedInsights(true);
                setViewMode('insights');
              }}
              activeOpacity={0.8}
              accessibilityRole="tab"
              accessibilityState={{ selected: viewMode === 'insights' }}
            >
              <Text
                style={[
                  styles.switcherOptionText,
                  viewMode === 'insights' && styles.switcherOptionTextActive,
                ]}
              >
                Insights
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* ======================================================== */}
        {/* 3. HORIZONTAL SLIDING PAGES TRACK: OVERVIEW ⇄ INSIGHTS    */}
        {/* ======================================================== */}
        <View
          style={{
            width: windowWidth,
            overflow: 'hidden',
            height:
              viewMode === 'overview'
                ? pageHeights.overview
                : pageHeights.insights,
          }}
        >
          <Animated.View
            style={[
              styles.slidingPagesTrack,
              {
                width: windowWidth * 2,
                alignItems: 'flex-start',
                transform: [{ translateX: pageSlideTranslateX }],
              },
            ]}
          >
            {/* Page 1: Overview */}
            <View
              style={[styles.slidingPageItem, { width: windowWidth }]}
              onLayout={(e) => {
                const h = Math.ceil(e.nativeEvent.layout.height);
                if (h > 0 && h !== pageHeights.overview) {
                  setPageHeights((prev) => ({ ...prev, overview: h }));
                }
              }}
            >
              {(isLoading && !homeData) || refreshing || isPhoneUnverified ? (
                <OverviewSkeleton
                  accountCount={accounts.length || undefined}
                  recentCount={recentTransactions.length || undefined}
                />
              ) : error && !homeData ? (
                <View style={styles.errorContainer}>
                  <AppIcon name="CircleAlert" size={36} color="#EF4444" />
                  <Text style={styles.errorTitle}>Unable to load financial data</Text>
                  <Text style={styles.errorSubtitle}>{error}</Text>
                  <TouchableOpacity style={styles.retryBtn} onPress={() => loadHome(false, true)} delayPressIn={0}>
                    <Text style={styles.retryBtnText}>Retry</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <>
                  {error && (
                    <TouchableOpacity
                      style={styles.staleBanner}
                      onPress={() => loadHome(true, true)}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityLabel="Retry refreshing home data"
                      delayPressIn={0}
                    >
                      <AppIcon name="CircleAlert" size={14} color={isDark ? '#FBBF24' : '#B45309'} />
                      <Text style={styles.staleBannerText} numberOfLines={1}>
                        Showing saved data · Tap to retry
                      </Text>
                    </TouchableOpacity>
                  )}
                  {/* B. UNIFIED HERO OVERVIEW CARD (Gradient + Flow Graph + Goals + Data Footer) */}
                  <BalanceOverviewCard
                    totalBalance={netBalance}
                    accountCount={accountCount}
                    accounts={accounts}
                    recentTransactions={homeData?.recentTransactions ?? []}
                    monthSpendTrend={monthSpendTrend}
                    spendGoalAnalysis={spendGoalAnalysis}
                    monthLabel={currentMonthShort}
                    income={totalIncome}
                    expenses={totalExpenses}
                    netFlow={monthlyNetFlow}
                    todaySpent={todaySpent}
                    dailyPace={dailyPace}
                    savingsRatePercent={monthlySavingsRate}
                    isDark={isDark}
                    replayKey={tabVisitCount + pullRefreshTick}
                    onPressAccounts={() => setAccountsModalVisible(true)}
                    onPressSpent={() => setViewMode('insights')}
                    onPressIncome={() => onOpenAddTransaction?.(TransactionType.INCOME)}
                    onPressGoal={() => setSpendGoalModalVisible(true)}
                    onPressRefresh={() => loadHome(true, true)}
                  />

                  {/* C. 4 CIRCULAR ACTION BUTTONS DIRECTLY BELOW CARD */}
                  {/* C1. 4 FLOATING CIRCULAR QUICK ACTIONS (polished contrast, full-column tap targets) */}
                  <View style={styles.actionCirclesRow}>
                    {/* Action 1: Record */}
                    <TouchableOpacity
                      style={styles.actionCircleItem}
                      delayPressIn={0}
                      activeOpacity={0.78}
                      onPress={() => onOpenAddTransaction?.(TransactionType.EXPENSE)}
                      accessibilityRole="button"
                      accessibilityLabel="Add transaction"
                    >
                      <View style={[styles.actionCircleBtn, styles.actionCirclePrimary]}>
                        <AppIcon
                          name="Plus"
                          size={22}
                          color={isDark ? '#000000' : '#FFFFFF'}
                          strokeWidth={2.6}
                        />
                      </View>
                      <Text
                        style={[styles.actionCircleLabel, styles.actionCircleLabelPrimary]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.85}
                      >
                        Record
                      </Text>
                    </TouchableOpacity>

                    {/* Action 2: Transactions */}
                    <TouchableOpacity
                      style={styles.actionCircleItem}
                      delayPressIn={0}
                      activeOpacity={0.78}
                      onPress={() => setAllExpensesModalVisible(true)}
                      accessibilityRole="button"
                      accessibilityLabel="All Transactions"
                    >
                      <View style={[styles.actionCircleBtn, styles.actionCircleSecondary]}>
                        <AppIcon
                          name="ListChecks"
                          size={20}
                          color={isDark ? '#38BDF8' : colors.navyPrimary}
                          strokeWidth={2.2}
                        />
                      </View>
                      <Text
                        style={styles.actionCircleLabel}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.82}
                      >
                        Transactions
                      </Text>
                    </TouchableOpacity>

                    {/* Action 3: Tracker */}
                    <TouchableOpacity
                      style={styles.actionCircleItem}
                      delayPressIn={0}
                      activeOpacity={0.78}
                      onPress={() => onNavigateToTab?.('PE Tracker')}
                      accessibilityRole="button"
                      accessibilityLabel="Open Tracker"
                    >
                      <View style={[styles.actionCircleBtn, styles.actionCircleSecondary]}>
                        <AppIcon
                          name="BarChart3"
                          size={20}
                          color={isDark ? '#34D399' : '#059669'}
                          strokeWidth={2.2}
                        />
                      </View>
                      <Text
                        style={styles.actionCircleLabel}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.85}
                      >
                        Tracker
                      </Text>
                    </TouchableOpacity>

                    {/* Action 4: Scan QR */}
                    <TouchableOpacity
                      style={styles.actionCircleItem}
                      delayPressIn={0}
                      activeOpacity={0.78}
                      onPress={() => setQrScannerOpen(true)}
                      accessibilityRole="button"
                      accessibilityLabel="Scan QR code"
                    >
                      <View style={[styles.actionCircleBtn, styles.actionCircleSecondary]}>
                        <AppIcon
                          name="QrCode"
                          size={20}
                          color={isDark ? '#F9AB55' : '#D97706'}
                          strokeWidth={2.2}
                        />
                      </View>
                      <Text
                        style={styles.actionCircleLabel}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.85}
                      >
                        Scan QR
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {/* C2. ACCOUNTS & WALLETS SNAPSHOT STRIP */}
                  <View style={styles.cardContainer}>
                    <View style={styles.cardHeaderRow}>
                      <Text style={styles.cardSectionTitle}>Your Accounts</Text>
                      <TouchableOpacity
                        activeOpacity={0.7}
                        onPress={() => setAccountsModalVisible(true)}
                        delayPressIn={0}
                      >
                        <Text style={styles.cardActionLink}>Manage →</Text>
                      </TouchableOpacity>
                    </View>

                    {accounts.length > 0 ? (
                      <ScrollView
                        horizontal
                        nestedScrollEnabled={true}
                        directionalLockEnabled={true}
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.accountsStripScroll}
                        onTouchStart={() => onHorizontalScrollLock?.(true)}
                        onTouchEnd={() => onHorizontalScrollLock?.(false)}
                        onTouchCancel={() => onHorizontalScrollLock?.(false)}
                        onScrollBeginDrag={() => onHorizontalScrollLock?.(true)}
                        onScrollEndDrag={() => onHorizontalScrollLock?.(false)}
                        onMomentumScrollEnd={() => onHorizontalScrollLock?.(false)}
                      >
                        {accounts.map((acc) => {
                          const accentColor =
                            acc.type === AccountType.CASH
                              ? '#10B981'
                              : acc.type === AccountType.WALLET
                              ? '#F59E0B'
                              : acc.type === AccountType.CREDIT_CARD
                              ? '#8B5CF6'
                              : colors.bluePrimary;

                          return (
                            <TouchableOpacity
                              key={acc.id}
                              style={[
                                styles.accountMiniCard,
                                { borderTopColor: accentColor, borderTopWidth: 3 },
                              ]}
                              activeOpacity={0.8}
                              onPress={() => setAccountsModalVisible(true)}
                              delayPressIn={0}
                            >
                              <View style={styles.accountMiniTop}>
                                <View
                                  style={[
                                    styles.accountMiniIconWrap,
                                    { backgroundColor: `${accentColor}1A` },
                                  ]}
                                >
                                  <Text style={styles.accountMiniEmoji}>
                                    {getAccountEmoji(acc.type)}
                                  </Text>
                                </View>
                                <Text style={styles.accountMiniType} numberOfLines={1}>
                                  {acc.type.replace('_', ' ')}
                                </Text>
                              </View>
                              <Text style={styles.accountMiniName} numberOfLines={1}>
                                {acc.name}
                              </Text>
                              <Text
                                style={[
                                  styles.accountMiniBalance,
                                  acc.balance < 0 && { color: '#EF4444' },
                                ]}
                                numberOfLines={1}
                              >
                                {`₹${acc.balance.toLocaleString('en-IN')}`}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>
                    ) : (
                      <TouchableOpacity
                        style={styles.emptyAccountsBtn}
                        onPress={() => setAccountsModalVisible(true)}
                        activeOpacity={0.8}
                        delayPressIn={0}
                      >
                        <AppIcon name="Plus" size={16} color={colors.bluePrimary} />
                        <Text style={styles.emptyAccountsBtnText}>
                          Add Cash, Bank, or Wallet Account
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>

                  {/* Meaningful Empty State Card when user has zero transactions */}
                  {!hasFinancialData && (
                    <View style={styles.emptyJourneyCard}>
                      <AppIcon name="ReceiptText" size={40} color={colors.bluePrimary} />
                      <Text style={styles.emptyJourneyTitle}>Your financial journey starts here</Text>
                      <Text style={styles.emptyJourneySubtitle}>
                        Add your first transaction to begin tracking your money, categories, and monthly flow.
                      </Text>
                      <TouchableOpacity
                        style={styles.firstTxBtn}
                        onPress={() => onOpenAddTransaction?.(TransactionType.EXPENSE)}
                        activeOpacity={0.85}
                        delayPressIn={0}
                      >
                        <AppIcon name="Plus" size={17} color="#FFFFFF" strokeWidth={2.5} />
                        <Text style={styles.firstTxBtnText}>Record First Transaction</Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  {/* E. SPENDING BY CATEGORY (SEGMENTED BAR + CATEGORY CARDS) */}
                  <View style={styles.cardContainer}>
                    <View style={styles.cardHeaderRow}>
                      <Text style={styles.cardSectionTitle}>Spending by category</Text>
                      <TouchableOpacity
                        style={styles.dropdownBadge}
                        activeOpacity={0.7}
                        onPress={() => {
                          setHasOpenedInsights(true);
                          setViewMode('insights');
                        }}
                        delayPressIn={0}
                      >
                        <Text style={styles.dropdownBadgeText}>This month ▾</Text>
                      </TouchableOpacity>
                    </View>

                    {categorySummary.length > 0 ? (
                      <>
                        {/* Segmented Horizontal Progress Bar */}
                        <View style={styles.segmentedBarTrack}>
                          {categorySummary.map((cat, idx) => (
                            <View
                              key={cat.category}
                              style={[
                                styles.segmentedBarSegment,
                                {
                                  width: `${cat.percentage}%`,
                                  backgroundColor: cat.color,
                                  borderTopLeftRadius: idx === 0 ? 5 : 0,
                                  borderBottomLeftRadius: idx === 0 ? 5 : 0,
                                  borderTopRightRadius:
                                    idx === categorySummary.length - 1 ? 5 : 0,
                                  borderBottomRightRadius:
                                    idx === categorySummary.length - 1 ? 5 : 0,
                                },
                              ]}
                            />
                          ))}
                        </View>

                        {/* Category Cards below bar */}
                        <View style={styles.categoryCardRow}>
                          {categorySummary.slice(0, 2).map((cat) => (
                            <TouchableOpacity
                              key={cat.category}
                              style={styles.categoryCard}
                              activeOpacity={0.7}
                              onPress={() => {
                                setHasOpenedInsights(true);
                                setViewMode('insights');
                              }}
                              delayPressIn={0}
                            >
                              <View style={styles.categoryCardTop}>
                                <View
                                  style={[styles.categoryDot, { backgroundColor: cat.color }]}
                                />
                                <Text style={styles.categoryCardTitle} numberOfLines={1}>
                                  {cat.category}
                                </Text>
                              </View>
                              <Text style={styles.categoryCardAmount}>
                                ₹{cat.amount.toLocaleString('en-IN')}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </>
                    ) : (
                      <View style={styles.emptySectionBox}>
                        <AppIcon name="BarChart3" size={28} color={isDark ? '#52525B' : '#94A3B8'} />
                        <Text style={styles.emptySectionText}>No category spending yet</Text>
                      </View>
                    )}
                  </View>

                  {/* F. RECENT ACTIVITY LIST */}
                  <View style={styles.cardContainer}>
                    <View style={styles.cardHeaderRow}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <Text style={styles.cardSectionTitle}>Recent Activity</Text>
                        {todaySpent > 0 && (
                          <Text style={styles.budgetSubInfo}>
                            · Today ₹{todaySpent.toLocaleString('en-IN')}
                          </Text>
                        )}
                      </View>
                      <TouchableOpacity
                        delayPressIn={0}
                        activeOpacity={0.7}
                        onPress={() => setRecentActivityModalVisible(true)}
                      >
                        <Text style={styles.cardActionLink}>View All</Text>
                      </TouchableOpacity>
                    </View>

                    {recentTransactions.length > 0 ? (
                      <View style={styles.activityList}>
                        {recentTransactions.map((tx, idx) => {
                          // Money in: income, and refunds coming back.
                          const isIncome =
                            tx.type === TransactionType.INCOME ||
                            tx.type === TransactionType.REFUND ||
                            tx.type === TransactionType.REIMBURSEMENT ||
                            tx.type === TransactionType.CASHBACK;
                          const catConfig = getCategoryIconConfig(tx.category || '', isDark);

                          return (
                            <TouchableOpacity
                              key={tx.id || idx}
                              activeOpacity={0.85}
                              onLongPress={() => setActionMenuTx(tx)}
                              delayLongPress={300}
                              style={[
                                styles.activityRow,
                                idx < recentTransactions.length - 1 && styles.activityRowDivider,
                              ]}
                              delayPressIn={0}
                            >
                              <View style={styles.activityLeft}>
                                <View
                                  style={[
                                    styles.activityIconCircle,
                                    { backgroundColor: catConfig.backgroundColor },
                                  ]}
                                >
                                  <AppIcon
                                    name={catConfig.iconName}
                                    size={16}
                                    color={catConfig.iconColor}
                                  />
                                </View>
                                <View style={styles.activityTextCol}>
                                  <Text style={styles.activityMerchantText} numberOfLines={1}>
                                    {tx.merchant || tx.category}
                                  </Text>
                                  <Text style={styles.activityMetaText} numberOfLines={1}>
                                    {transactionMetaLine(tx, { title: tx.merchant || tx.category })}
                                  </Text>
                                  {transactionQuietBadges(tx).length > 0 ? (
                                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 4 }}>
                                      {transactionQuietBadges(tx).map((badge) => (
                                        <View key={badge} style={{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#EEF2F7', borderWidth: StyleSheet.hairlineWidth, borderColor: isDark ? 'rgba(255,255,255,0.20)' : '#CBD5E1' }}>
                                          <Text style={{ fontSize: 11, fontWeight: '600', color: isDark ? 'rgba(255,255,255,0.78)' : '#475569' }} numberOfLines={1}>{badge}</Text>
                                        </View>
                                      ))}
                                    </View>
                                  ) : null}
                                </View>
                              </View>

                              <Text
                                style={[
                                  styles.activityAmountText,
                                  {
                                    color: isIncome
                                      ? '#16A34A'
                                      : isDark
                                      ? '#FFFFFF'
                                      : '#0F172A',
                                  },
                                ]}
                              >
                                {isIncome ? '+' : '-'}₹{tx.amount.toLocaleString('en-IN')}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    ) : (
                      <View style={styles.emptySectionBox}>
                        <AppIcon name="ReceiptText" size={28} color={isDark ? '#52525B' : '#94A3B8'} />
                        <Text style={styles.emptySectionText}>No transactions recorded</Text>
                      </View>
                    )}
                  </View>
                </>
              )}
            </View>
            {/* End Page 1: Overview */}

            {/* Page 2: Insights (lazy-mounted on first visit so startup only loads Overview) */}
            <View
              style={[styles.slidingPageItem, { width: windowWidth }]}
              onLayout={(e) => {
                const h = Math.ceil(e.nativeEvent.layout.height);
                if (h > 0 && h !== pageHeights.insights) {
                  setPageHeights((prev) => ({ ...prev, insights: h }));
                }
              }}
            >
              {!hasOpenedInsights && viewMode !== 'insights' ? (
                <InsightsSkeleton period={timeRange} />
              ) : (
                <>
              {/* ======================================================== */}
              {/* VIEW 2: INSIGHTS (REFERENCE HTML + ARTHA LIGHT/DARK UI)  */}
              {/* ======================================================== */}
              {/* Straight into Hero Card — Period picker, Month/Week/Year chip & steppers live in the Hero header */}
              {((isLoadingInsights && !activeInsightsData) ||
                (!activeInsightsData && !insightsError) ||
                refreshing) ? (
                <InsightsSkeleton period={timeRange} />
              ) : (
                <InsightsView
                  data={activeInsightsData}
                  error={insightsError}
                  isDark={isDark}
                  onRetry={() => loadInsights(true)}
                  onRefreshInsights={() => loadInsights(true)}
                  onOpenAddExpense={() => onOpenAddTransaction?.(TransactionType.EXPENSE)}
                  onOpenAllTransactions={() => setAllExpensesModalVisible(true)}
                  onGoPrevPeriod={handlePrevPeriod}
                  onGoNextPeriod={handleNextPeriod}
                  canGoPrevPeriod={insightsPeriodInfo.canGoPrev}
                  canGoNextPeriod={insightsPeriodInfo.canGoNext}
                  periodLabel={insightsPeriodInfo.label}
                  timeRange={timeRange}
                  onChangeTimeRange={setTimeRange}
                  periodOptions={(() => {
                    const opts: Array<{
                      key: string;
                      label: string;
                      anchorDate: Date;
                      isCurrent: boolean;
                    }> = [];
                    const currentStart =
                      timeRange === 'week'
                        ? new Date(
                            todayDate.getFullYear(),
                            todayDate.getMonth(),
                            todayDate.getDate() - ((todayDate.getDay() + 6) % 7),
                          )
                        : timeRange === 'month'
                          ? new Date(todayDate.getFullYear(), todayDate.getMonth(), 1)
                          : new Date(todayDate.getFullYear(), 0, 1);
                    const anchorStart =
                      timeRange === 'week'
                        ? new Date(
                            insightsAnchorDate.getFullYear(),
                            insightsAnchorDate.getMonth(),
                            insightsAnchorDate.getDate() - ((insightsAnchorDate.getDay() + 6) % 7),
                          )
                        : timeRange === 'month'
                          ? new Date(insightsAnchorDate.getFullYear(), insightsAnchorDate.getMonth(), 1)
                          : new Date(insightsAnchorDate.getFullYear(), 0, 1);
                    let cursor = currentStart;
                    while (opts.length < 20) {
                      const lbl =
                        timeRange === 'year'
                          ? String(cursor.getFullYear())
                          : timeRange === 'month'
                            ? cursor.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
                            : (() => {
                                const end = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 6);
                                return `${cursor.getDate()} ${cursor.toLocaleDateString('en-IN', { month: 'short' })} – ${end.getDate()} ${end.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}`;
                              })();
                      opts.push({
                        key: toLocalDateKey(cursor),
                        label: lbl,
                        anchorDate: new Date(cursor.getTime()),
                        isCurrent: toLocalDateKey(cursor) === toLocalDateKey(anchorStart),
                      });
                      const next =
                        timeRange === 'week'
                          ? new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() - 7)
                          : timeRange === 'month'
                            ? new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1)
                            : new Date(cursor.getFullYear() - 1, 0, 1);
                      const curEnd =
                        timeRange === 'week'
                          ? new Date(next.getFullYear(), next.getMonth(), next.getDate() + 6)
                          : timeRange === 'month'
                            ? new Date(next.getFullYear(), next.getMonth() + 1, 0)
                            : new Date(next.getFullYear(), 11, 31);
                      if (curEnd.getTime() < minJoinDate.getTime()) break;
                      cursor = next;
                    }
                    return opts;
                  })()}
                  onSelectPeriodOption={(date) => setInsightsAnchorDate(date)}
                  onJumpToToday={() => setInsightsAnchorDate(startOfLocalDay())}
                  onScrubLockChange={onHorizontalScrollLock}
                />
              )}
                </>
              )}
            </View>
            {/* End Page 2: Insights */}
          </Animated.View>
        </View>

        <View style={styles.bottomSpacer} />
      </ScrollView>

      {/* ======================================================== */}
      {/* RECENT ACTIVITY LONG-PRESS OPTION MENU (lazy-mounted)    */}
      {/* ======================================================== */}
      {actionMenuTx ? (
      <TransactionActionMenuModal
        transaction={actionMenuTx}
        onClose={() => setActionMenuTx(null)}
        onEdit={(tx) => onEditTransaction?.(tx)}
        onOpenCollaborativeSource={onOpenCollaborativeSource}
      />
      ) : null}

      {/* ======================================================== */}
      {/* ACCOUNTS & WALLETS MANAGEMENT MODAL                      */}
      {/* ======================================================== */}
      <AccountsModal
        visible={accountsModalVisible}
        onClose={() => setAccountsModalVisible(false)}
        onChanged={() => {
          queryClient.invalidateQueries(['ledger-insights']);
          loadHome(true);
        }}
        onOpenTransfer={() => onOpenAddTransaction?.(TransactionType.TRANSFER)}
      />

      {/* ======================================================== */}
      {/* ALL TRANSACTIONS SHEET (SAME 88% WINDOW AS OTHER SHEETS) */}
      {/* ======================================================== */}
      <BottomSheetModal
        visible={allExpensesModalVisible}
        onClose={() => setAllExpensesModalVisible(false)}
        height="88%"
        maxHeight="90%"
      >
        <HistoryScreen
          selectedDate={todayDate}
          embeddedInSheet
          initialShowAllDates
          onClose={() => setAllExpensesModalVisible(false)}
          onEditTransaction={(tx) => {
            setAllExpensesModalVisible(false);
            onEditTransaction?.(tx);
          }}
        />
      </BottomSheetModal>

      {/* ======================================================== */}
      {/* NOTIFICATIONS FULL-SCREEN MODAL (lazy-mounted)           */}
      {/* ======================================================== */}
      {notificationsModalVisible ? (
      <NotificationsModal
        visible={notificationsModalVisible}
        onClose={() => setNotificationsModalVisible(false)}
        notifications={notifications}
        onMarkAsRead={handleMarkNotificationAsRead}
        onDeleteNotification={handleDeleteNotification}
        onMarkAllAsRead={handleMarkAllNotificationsAsRead}
        onClearAll={handleClearAllNotifications}
        onOpenNotification={(item) => {
          if (onOpenNotificationActivity?.(item.payload)) {
            setNotificationsModalVisible(false);
          }
        }}
      />
      ) : null}

      {/* Monthly Spend Goal Bottom Sheet Modal (persisted & analyzed on backend) */}
      <SpendGoalModal
        visible={spendGoalModalVisible}
        currentGoal={spendGoalAnalysis?.monthlyLimit ?? null}
        currentMonthSpent={spendGoalAnalysis?.spent ?? totalExpenses}
        monthLabel={currentMonthShort}
        onClose={() => setSpendGoalModalVisible(false)}
        onSave={handleSaveSpendGoal}
      />

      {/* Recent Activity Feed Sheet (notification-style grouped by day) */}
      <RecentActivityModal
        visible={recentActivityModalVisible}
        onClose={() => setRecentActivityModalVisible(false)}
        onEditTransaction={onEditTransaction}
        onOpenCollaborativeSource={onOpenCollaborativeSource}
      />

      {/* Lazy-mounted QR Scanner Modal (opens scanned friend profile in Groups) */}
      {qrScannerOpen ? (
        <QrScannerModal
          visible={qrScannerOpen}
          onClose={() => setQrScannerOpen(false)}
          onOpenUserProfile={(uid) => {
            setQrScannerOpen(false);
            onOpenUserProfile?.(uid);
          }}
        />
      ) : null}
    </View>
  );
});

const createStyles = (themeColors: typeof colors, isDark: boolean) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: isDark ? '#000000' : '#F2F3F7',
    },
    scrollContent: {
      paddingTop: 12,
      paddingHorizontal: 0,
      paddingBottom: 40,
    },
    slidingPagesTrack: {
      flexDirection: 'row',
    },
    slidingPageItem: {
      paddingHorizontal: 16,
    },
    bottomSpacer: {
      height: 96,
    },

    // Loading / Error
    loadingContainer: {
      paddingVertical: 60,
      alignItems: 'center',
      justifyContent: 'center',
    },
    loadingText: {
      fontSize: 14,
      fontWeight: '600',
      color: isDark ? '#A1A1AA' : '#64748B',
      marginTop: 12,
    },
    errorContainer: {
      backgroundColor: isDark ? '#1C1917' : '#FEF2F2',
      borderRadius: 18,
      padding: 24,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: isDark ? '#7F1D1D' : '#FCA5A5',
      marginBottom: 20,
    },
    errorTitle: {
      fontSize: 16,
      fontWeight: '700',
      color: '#EF4444',
      marginTop: 8,
      marginBottom: 4,
    },
    errorSubtitle: {
      fontSize: 13,
      color: isDark ? '#A1A1AA' : '#64748B',
      textAlign: 'center',
      marginBottom: 16,
    },
    retryBtn: {
      backgroundColor: colors.bluePrimary,
      paddingVertical: 10,
      paddingHorizontal: 20,
      borderRadius: 12,
    },
    retryBtnText: {
      color: '#FFFFFF',
      fontWeight: '700',
      fontSize: 13.5,
    },
    staleBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      backgroundColor: isDark ? 'rgba(245, 158, 11, 0.14)' : '#FEF3C7',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(245, 158, 11, 0.35)' : '#FCD34D',
      borderRadius: 12,
      paddingVertical: 8,
      paddingHorizontal: 12,
      marginBottom: 12,
    },
    staleBannerText: {
      fontSize: 12.5,
      fontWeight: '600',
      color: isDark ? '#FBBF24' : '#92400E',
    },

    // Empty Journey Card
    emptyJourneyCard: {
      backgroundColor: isDark ? '#000000' : '#F3F6FC',
      borderRadius: 24,
      padding: 22,
      marginBottom: 16,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.16)' : '#DCE3F0',
      shadowColor: isDark ? '#000000' : '#334155',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: isDark ? 0 : 0.1,
      shadowRadius: 18,
      elevation: isDark ? 0 : 4,
    },
    emptyJourneyTitle: {
      fontSize: 17,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#0F172A',
      marginTop: 10,
      marginBottom: 6,
      textAlign: 'center',
    },
    emptyJourneySubtitle: {
      fontSize: 13,
      color: isDark ? 'rgba(255, 255, 255, 0.64)' : '#64748B',
      textAlign: 'center',
      lineHeight: 19,
      marginBottom: 16,
      paddingHorizontal: 8,
    },
    firstTxBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.bluePrimary,
      paddingVertical: 12,
      paddingHorizontal: 20,
      borderRadius: 14,
    },
    firstTxBtnText: {
      fontSize: 14,
      fontWeight: '700',
      color: '#FFFFFF',
    },
    emptySectionBox: {
      paddingVertical: 18,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    emptySectionText: {
      fontSize: 13,
      fontWeight: '500',
      color: isDark ? 'rgba(255, 255, 255, 0.42)' : '#94A3B8',
    },

    // Top Segmented Switcher (Overview | Insights)
    topSwitcherWrapper: {
      alignItems: 'center',
      marginBottom: 14,
      paddingHorizontal: 16,
    },
    topSwitcherPill: {
      flexDirection: 'row',
      backgroundColor: isDark ? '#000000' : '#E2E8F0',
      borderRadius: 22,
      position: 'relative',
      height: 40,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.20)' : 'transparent',
    },
    sliderIndicatorPill: {
      position: 'absolute',
      left: SWITCHER_PADDING,
      top: SWITCHER_PADDING,
      bottom: SWITCHER_PADDING,
      backgroundColor: isDark ? 'rgba(255, 255, 255, 0.14)' : '#FFFFFF',
      borderRadius: 18,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.2)' : 'rgba(255, 255, 255, 0.9)',
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: isDark ? 0 : 0.12,
      shadowRadius: 5,
      elevation: isDark ? 0 : 3,
    },
    switcherOption: {
      alignItems: 'center',
      justifyContent: 'center',
      height: '100%',
      zIndex: 2,
    },
    switcherOptionText: {
      fontSize: 13,
      fontWeight: '600',
      color: isDark ? 'rgba(255, 255, 255, 0.42)' : '#64748B',
    },
    switcherOptionTextActive: {
      color: isDark ? '#FFFFFF' : colors.textPrimary,
      fontWeight: '700',
    },

    // Header
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 16,
      paddingHorizontal: 16,
      paddingTop: 2,
    },
    headerLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      flex: 1,
      marginRight: 12,
    },
    headerAvatarImage: {
      width: 46,
      height: 46,
      borderRadius: 23,
    },
    headerAvatarInitial: {
      fontSize: 19,
      fontWeight: '700',
      color: isDark ? '#FFFFFF' : '#031D44',
    },
    logoCircle: {
      width: 48,
      height: 48,
      borderRadius: 24,
      overflow: 'hidden',
      backgroundColor: isDark ? '#000000' : '#FFFFFF',
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 12,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.20)' : '#E2E8F0',
      shadowColor: '#031D44',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: isDark ? 0 : 0.06,
      shadowRadius: 6,
      elevation: isDark ? 0 : 2,
    },
    greetingBox: {
      justifyContent: 'center',
      flex: 1,
    },
    greetingText: {
      fontFamily: Platform.select({
        ios: 'AvenirNextCondensed-Heavy',
        android: 'sans-serif-condensed',
        default: 'System',
      }),
      fontSize: 18,
      fontWeight: '900',
      color: isDark ? '#F58A07' : '#084887',
      letterSpacing: 0.5,
      textTransform: 'uppercase',
      marginBottom: 1,
    },
    userNameText: {
      fontFamily: Platform.select({
        ios: 'AvenirNext-Heavy',
        android: 'sans-serif-black',
        default: 'System',
      }),
      fontSize: 20,
      fontWeight: '900',
      color: isDark ? '#FFFFFF' : '#031D44',
      letterSpacing: -0.4,
      textTransform: 'uppercase',
      lineHeight: 28,
    },
    notificationBtn: {
      width: 46,
      height: 46,
      borderRadius: 23,
      backgroundColor: isDark ? '#000000' : '#FFFFFF',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.20)' : '#E2E8F0',
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: '#031D44',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: isDark ? 0 : 0.05,
      shadowRadius: 6,
      elevation: isDark ? 0 : 1,
    },
    notificationDot: {
      position: 'absolute',
      top: 11,
      right: 12,
      width: 7,
      height: 7,
      borderRadius: 3.5,
      backgroundColor: '#EF4444',
    },

    // Total Balance Card
    balanceCard: {
      backgroundColor: isDark ? '#000000' : colors.navyDeep,
      borderRadius: 24,
      padding: 20,
      marginBottom: 20,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: isDark ? '#F58A07' : colors.liquidGlassPill,
      shadowColor: '#01151E',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: isDark ? 0 : 0.35,
      shadowRadius: 16,
      elevation: isDark ? 0 : 8,
    },
    accentCircleOuter: {
      position: 'absolute',
      top: -30,
      right: -30,
      width: 110,
      height: 110,
      borderRadius: 55,
      backgroundColor: isDark ? 'rgba(245, 138, 7, 0.25)' : colors.bluePrimary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    accentCircleInner: {
      width: 70,
      height: 70,
      borderRadius: 35,
      backgroundColor: isDark ? '#000000' : colors.navyDeep,
    },
    balanceTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 4,
    },
    balanceLabel: {
      fontSize: 11.5,
      color: 'rgba(255, 255, 255, 0.7)',
      fontWeight: '700',
      letterSpacing: 1.2,
    },
    eyeBtn: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: 'rgba(255, 255, 255, 0.12)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    balanceAmount: {
      fontSize: 36,
      fontWeight: '800',
      color: '#FFFFFF',
      letterSpacing: -0.8,
      fontVariant: ['tabular-nums'],
    },
    balanceCurrency: {
      fontSize: 24,
      fontWeight: '700',
      color: 'rgba(255, 255, 255, 0.85)',
    },
    balanceFraction: {
      fontSize: 20,
      fontWeight: '700',
      color: 'rgba(255, 255, 255, 0.55)',
    },
    heroAccountsPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      backgroundColor: 'rgba(255, 255, 255, 0.12)',
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.20)',
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 12,
    },
    heroAccountsPillText: {
      fontSize: 12,
      fontWeight: '600',
      color: '#FFFFFF',
    },
    heroPulseRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: 6,
      gap: 8,
    },
    heroPulseText: {
      fontSize: 12.5,
      fontWeight: '600',
      color: 'rgba(255, 255, 255, 0.72)',
      flexShrink: 1,
    },
    heroDivider: {
      height: 1,
      backgroundColor: 'rgba(255, 255, 255, 0.1)',
      marginTop: 16,
      marginBottom: 14,
    },
    accountsLink: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
      paddingVertical: 2,
      flexShrink: 1,
    },
    todayChip: {
      backgroundColor: 'rgba(255, 255, 255, 0.1)',
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: 10,
    },
    todayChipText: {
      fontSize: 11.5,
      fontWeight: '600',
      color: 'rgba(255, 255, 255, 0.85)',
    },
    accountsLinkText: {
      fontSize: 12.5,
      fontWeight: '600',
      color: 'rgba(255, 255, 255, 0.72)',
    },
    monthPanel: {
      backgroundColor: 'rgba(255, 255, 255, 0.07)',
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.16)',
      borderRadius: 18,
      padding: 14,
    },
    monthPanelHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 10,
    },
    monthTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      flexShrink: 1,
    },
    monthPaceInline: {
      fontSize: 11.5,
      fontWeight: '600',
      color: 'rgba(255, 255, 255, 0.6)',
    },
    monthTopSpendRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginTop: 10,
      paddingTop: 9,
      borderTopWidth: 1,
      borderTopColor: 'rgba(255, 255, 255, 0.16)',
    },
    monthTopSpendDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
    },
    monthTopSpendText: {
      fontSize: 11.5,
      fontWeight: '600',
      color: 'rgba(255, 255, 255, 0.78)',
      flex: 1,
    },
    monthPanelTitle: {
      fontSize: 13,
      fontWeight: '700',
      color: '#FFFFFF',
    },
    monthPanelHint: {
      fontSize: 11.5,
      fontWeight: '600',
      color: 'rgba(255, 255, 255, 0.65)',
    },
    monthBadge: {
      backgroundColor: 'rgba(16, 185, 129, 0.18)',
      paddingHorizontal: 9,
      paddingVertical: 3,
      borderRadius: 10,
    },
    monthBadgeWarn: {
      backgroundColor: 'rgba(239, 68, 68, 0.2)',
    },
    monthBadgeText: {
      fontSize: 11,
      fontWeight: '700',
      color: '#34D399',
    },
    monthBadgeTextWarn: {
      color: '#F87171',
    },
    monthTrack: {
      height: 6,
      borderRadius: 3,
      backgroundColor: 'rgba(255, 255, 255, 0.12)',
      overflow: 'hidden',
      marginBottom: 14,
    },
    monthTrackFill: {
      height: '100%',
      borderRadius: 3,
      backgroundColor: isDark ? '#F58A07' : '#60A5FA',
    },
    monthTrackFillWarn: {
      backgroundColor: '#F87171',
    },
    monthStatsRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    monthStat: {
      flex: 1,
    },
    monthStatDivider: {
      width: 1,
      height: 28,
      marginHorizontal: 10,
      backgroundColor: 'rgba(255, 255, 255, 0.1)',
    },
    monthStatLabelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      marginBottom: 3,
    },
    monthStatDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
    },
    monthStatDotIn: {
      backgroundColor: '#34D399',
    },
    monthStatDotOut: {
      backgroundColor: '#F87171',
    },
    monthStatDotNet: {
      backgroundColor: isDark ? '#F58A07' : '#60A5FA',
    },
    monthStatLabel: {
      fontSize: 11,
      fontWeight: '600',
      color: 'rgba(255, 255, 255, 0.65)',
    },
    monthStatValue: {
      fontSize: 14,
      fontWeight: '700',
      color: '#FFFFFF',
      fontVariant: ['tabular-nums'],
    },
    monthStatValueWarn: {
      color: '#F87171',
    },

    // 4 Circular Action Buttons
    actionCirclesRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      marginBottom: 18,
      paddingHorizontal: 6,
      gap: 10,
    },
    actionCircleItem: {
      flex: 1,
      alignItems: 'center',
    },
    actionCircleBtn: {
      width: 58,
      height: 58,
      borderRadius: 29,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 7,
    },
    actionCirclePrimary: {
      backgroundColor: isDark ? '#F58A07' : colors.navyPrimary,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.2)' : 'rgba(255, 255, 255, 0.2)',
      shadowColor: isDark ? '#F58A07' : colors.navyPrimary,
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: isDark ? 0.3 : 0.3,
      shadowRadius: 12,
      elevation: isDark ? 0 : 5,
    },
    actionCircleSecondary: {
      backgroundColor: isDark ? '#0F0F12' : '#FFFFFF',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.16)' : '#DCE3F0',
      shadowColor: isDark ? '#000000' : '#031D44',
      shadowOffset: { width: 0, height: 5 },
      shadowOpacity: isDark ? 0 : 0.08,
      shadowRadius: 10,
      elevation: isDark ? 0 : 3,
    },
    actionCircleLabel: {
      fontSize: 11.5,
      fontWeight: '700',
      color: isDark ? 'rgba(255, 255, 255, 0.84)' : '#334155',
      textAlign: 'center',
    },
    actionCircleLabelPrimary: {
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#031D44',
    },

    // Card Containers
    cardContainer: {
      backgroundColor: isDark ? '#000000' : '#F3F6FC',
      borderRadius: 24,
      padding: 18,
      marginBottom: 16,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.16)' : '#DCE3F0',
      shadowColor: isDark ? '#000000' : '#334155',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: isDark ? 0 : 0.1,
      shadowRadius: 18,
      elevation: isDark ? 0 : 4,
    },
    cardHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 12,
    },
    cardSectionTitle: {
      fontSize: 16,
      fontWeight: '700',
      color: isDark ? '#FFFFFF' : '#0F172A',
      letterSpacing: -0.2,
    },
    cardActionLink: {
      fontSize: 13,
      fontWeight: '600',
      color: isDark ? '#F58A07' : colors.bluePrimary,
    },
    dropdownBadge: {
      backgroundColor: isDark ? '#000000' : '#F1F5F9',
      borderWidth: isDark ? 1 : 0,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.20)' : 'transparent',
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 12,
    },
    dropdownBadgeText: {
      fontSize: 12,
      fontWeight: '600',
      color: isDark ? 'rgba(255, 255, 255, 0.64)' : '#475569',
    },

    // Budget Card Elements
    budgetRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      marginBottom: 10,
    },
    budgetText: {
      marginBottom: 10,
    },
    budgetBold: {
      fontSize: 20,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    budgetRegular: {
      fontSize: 15,
      fontWeight: '500',
      color: isDark ? '#A1A1AA' : '#64748B',
    },
    progressBarTrack: {
      height: 8,
      backgroundColor: isDark ? '#262626' : '#E2E8F0',
      borderRadius: 4,
      overflow: 'hidden',
      marginBottom: 8,
    },
    progressBarFill: {
      height: '100%',
      borderRadius: 4,
    },
    budgetSubInfo: {
      fontSize: 12,
      color: isDark ? '#71717A' : '#64748B',
      fontWeight: '500',
    },

    // Segmented Bar Track
    segmentedBarTrack: {
      flexDirection: 'row',
      height: 10,
      borderRadius: 5,
      overflow: 'hidden',
      marginBottom: 14,
    },
    segmentedBarSegment: {
      height: '100%',
    },
    categoryCardRow: {
      flexDirection: 'row',
      gap: 12,
    },
    categoryCard: {
      flex: 1,
      backgroundColor: isDark ? '#000000' : '#FFFFFF',
      borderRadius: 18,
      padding: 12,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.16)' : '#DCE3F0',
    },
    categoryCardTop: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: 6,
      gap: 6,
    },
    categoryDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
    },
    categoryCardTitle: {
      fontSize: 12,
      fontWeight: '600',
      color: isDark ? '#A1A1AA' : '#475569',
    },
    categoryCardAmount: {
      fontSize: 15,
      fontWeight: '700',
      color: isDark ? '#FFFFFF' : '#0F172A',
    },

    // Recent Activity
    activityList: {
      marginTop: 2,
    },
    activityRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: 10,
    },
    activityRowDivider: {
      borderBottomWidth: 1,
      borderBottomColor: isDark ? '#1E1E1E' : '#F1F5F9',
    },
    activityLeft: {
      flex: 1,
      minWidth: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      marginRight: 12,
    },
    activityTextCol: {
      flex: 1,
      minWidth: 0,
    },
    activityIconCircle: {
      width: 38,
      height: 38,
      borderRadius: 19,
      alignItems: 'center',
      justifyContent: 'center',
    },
    activityMerchantText: {
      fontSize: 14,
      fontWeight: '600',
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    activityMetaText: {
      fontSize: 11.5,
      color: isDark ? '#71717A' : '#64748B',
      marginTop: 2,
    },
    activityAmountText: {
      fontSize: 14.5,
      fontWeight: '700',
      flexShrink: 0,
    },

    // ========================================================
    // INSIGHTS VIEW STYLES
    // ========================================================
    insightsHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 16,
      paddingHorizontal: 4,
    },
    insightsTitle: {
      fontSize: 26,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#0F172A',
      letterSpacing: -0.4,
    },
    insightsSubtitle: {
      fontSize: 13,
      color: isDark ? '#A1A1AA' : '#64748B',
      fontWeight: '500',
      marginTop: 2,
    },
    filterBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: isDark ? '#000000' : '#FFFFFF',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.20)' : '#E2E8F0',
      alignItems: 'center',
      justifyContent: 'center',
    },
    timeRangePillContainer: {
      flexDirection: 'row',
      backgroundColor: isDark ? '#000000' : '#F1F5F9',
      borderWidth: isDark ? 1 : 0,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.20)' : 'transparent',
      borderRadius: 14,
      padding: 4,
      marginBottom: 16,
    },
    timeRangeTab: {
      flex: 1,
      paddingVertical: 8,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 10,
    },
    timeRangeTabActive: {
      backgroundColor: isDark ? 'rgba(255, 255, 255, 0.14)' : '#FFFFFF',
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: isDark ? 0 : 0.1,
      shadowRadius: 3,
      elevation: isDark ? 0 : 2,
    },
    timeRangeTabText: {
      fontSize: 13,
      fontWeight: '600',
      color: isDark ? 'rgba(255, 255, 255, 0.42)' : '#64748B',
    },
    timeRangeTabTextActive: {
      color: isDark ? '#FFFFFF' : '#0F172A',
      fontWeight: '700',
    },
    monthPaginationRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 16,
      paddingHorizontal: 8,
    },
    monthNavArrow: {
      padding: 6,
    },
    monthPaginationText: {
      fontSize: 15,
      fontWeight: '700',
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    totalSpentCard: {
      backgroundColor: isDark ? '#000000' : '#F3F6FC',
      borderRadius: 24,
      padding: 22,
      marginBottom: 18,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.16)' : '#DCE3F0',
      shadowColor: isDark ? '#000000' : '#334155',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: isDark ? 0 : 0.1,
      shadowRadius: 18,
      elevation: isDark ? 0 : 4,
    },
    totalSpentCaption: {
      fontSize: 13,
      color: isDark ? 'rgba(255, 255, 255, 0.65)' : '#64748B',
      fontWeight: '600',
      marginBottom: 6,
    },
    totalSpentAmount: {
      fontSize: 34,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#0F172A',
      letterSpacing: -0.5,
      marginBottom: 12,
    },
    trendBadge: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: isDark ? 'rgba(74, 222, 128, 0.12)' : 'rgba(16, 185, 129, 0.12)',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(74, 222, 128, 0.22)' : 'rgba(16, 185, 129, 0.22)',
      borderRadius: 999,
      paddingHorizontal: 11,
      paddingVertical: 5,
      gap: 4,
      marginBottom: 14,
    },
    trendBadgeText: {
      fontSize: 12,
      fontWeight: '700',
      color: isDark ? '#4ADE80' : '#059669',
    },
    dailyAverageText: {
      fontSize: 12,
      color: isDark ? 'rgba(255, 255, 255, 0.6)' : '#64748B',
      fontWeight: '500',
    },

    // Donut Section
    donutSectionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 16,
      paddingVertical: 6,
    },
    donutChartWrapper: {
      width: 112,
      height: 112,
      alignItems: 'center',
      justifyContent: 'center',
    },
    donutCenterHole: {
      position: 'absolute',
      alignItems: 'center',
      justifyContent: 'center',
    },
    donutCenterCount: {
      fontSize: 20,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    donutCenterLabel: {
      fontSize: 9.5,
      fontWeight: '500',
      color: isDark ? '#A1A1AA' : '#64748B',
    },
    donutLegendList: {
      flex: 1,
      gap: 8,
    },
    donutLegendItem: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    donutLegendLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      flex: 1,
    },
    donutLegendName: {
      fontSize: 12.5,
      fontWeight: '600',
      color: isDark ? '#D4D4D8' : '#334155',
    },
    donutLegendPercent: {
      fontSize: 12.5,
      fontWeight: '700',
      color: isDark ? '#FFFFFF' : '#0F172A',
    },

    // Insights List View
    insightsCategoryList: {
      gap: 10,
      paddingVertical: 4,
    },
    insightsCategoryListItem: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: 6,
    },
    insightsCatLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    insightsCatName: {
      fontSize: 13.5,
      fontWeight: '600',
      color: isDark ? '#D4D4D8' : '#1E293B',
    },
    insightsCatRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    insightsCatAmount: {
      fontSize: 13.5,
      fontWeight: '700',
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    insightsCatPercent: {
      fontSize: 12,
      fontWeight: '600',
      color: isDark ? '#A1A1AA' : '#64748B',
      width: 32,
      textAlign: 'right',
    },

    // Drilldown Modal
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0, 0, 0, 0.6)',
      justifyContent: 'flex-end',
    },
    drilldownSheet: {
      paddingHorizontal: 22,
      paddingTop: 8,
      paddingBottom: 28,
    },
    modalHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 16,
    },
    modalCloseBtn: {
      padding: 6,
    },
    drilldownSheetTitle: {
      fontSize: 17,
      fontWeight: '700',
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    drilldownHero: {
      alignItems: 'center',
      marginBottom: 20,
    },
    drilldownIconSquare: {
      width: 52,
      height: 52,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 12,
    },
    drilldownAmount: {
      fontSize: 30,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#0F172A',
      marginBottom: 4,
    },
    drilldownTrend: {
      fontSize: 13,
      color: '#EA580C',
      fontWeight: '600',
    },
    drilldownBudgetCard: {
      backgroundColor: isDark ? '#000000' : '#F8FAFC',
      borderRadius: 16,
      padding: 16,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.20)' : '#E2E8F0',
      marginBottom: 16,
    },
    drilldownBudgetTitle: {
      fontSize: 14,
      fontWeight: '700',
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    drilldownDoneBtn: {
      backgroundColor: isDark ? '#F58A07' : colors.bluePrimary,
      borderRadius: 16,
      paddingVertical: 14,
      alignItems: 'center',
    },
    drilldownDoneBtnText: {
      fontSize: 15,
      fontWeight: '700',
      color: isDark ? '#000000' : '#FFFFFF',
    },

    // Goals Modal
    goalsSheet: {
      backgroundColor: isDark ? '#000000' : '#FFFFFF',
      borderRadius: 24,
      padding: 24,
      marginHorizontal: 24,
      alignSelf: 'center',
      marginTop: 'auto',
      marginBottom: 'auto',
      width: '88%',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.20)' : 'transparent',
    },
    goalsTitle: {
      fontSize: 18,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#0F172A',
      marginBottom: 10,
    },
    goalsSubtitle: {
      fontSize: 13.5,
      color: isDark ? 'rgba(255, 255, 255, 0.64)' : '#475569',
      lineHeight: 20,
      marginBottom: 20,
    },
    balanceInsightStrip: {
      marginTop: 12,
      paddingTop: 10,
      borderTopWidth: 1,
      borderTopColor: 'rgba(255, 255, 255, 0.20)',
    },
    balanceInsightText: {
      fontSize: 12,
      fontWeight: '600',
      color: 'rgba(255, 255, 255, 0.88)',
    },
    actionCircleDisabled: {
      opacity: 0.45,
    },
    filterActiveDot: {
      position: 'absolute',
      top: 7,
      right: 7,
      width: 7,
      height: 7,
      borderRadius: 4,
      backgroundColor: colors.bluePrimary,
    },
    monthNavArrowDisabled: {
      opacity: 0.45,
    },
    insightsHighlightPill: {
      fontSize: 11.5,
      fontWeight: '700',
      color: colors.bluePrimary,
    },
    insightsKpiRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingTop: 4,
    },
    insightsKpiCol: {
      flex: 1,
      alignItems: 'center',
    },
    insightsKpiLabel: {
      fontSize: 11,
      fontWeight: '600',
      color: isDark ? '#A1A1AA' : '#64748B',
      marginBottom: 4,
    },
    insightsKpiValue: {
      fontSize: 14,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    insightsKpiDivider: {
      width: 1,
      height: 28,
      backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#F1F5F9',
    },
    takeawaysList: {
      gap: 10,
      marginTop: 4,
    },
    takeawayRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    takeawayIconBox: {
      width: 30,
      height: 30,
      borderRadius: 9,
      alignItems: 'center',
      justifyContent: 'center',
    },
    takeawayText: {
      flex: 1,
      fontSize: 12.5,
      lineHeight: 18,
      fontWeight: '500',
      color: isDark ? '#E4E4E7' : '#334155',
    },
    trendBarsRow: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      justifyContent: 'space-between',
      gap: 6,
      height: 112,
      paddingTop: 8,
    },
    trendBarCol: {
      flex: 1,
      alignItems: 'center',
      height: '100%',
      justifyContent: 'flex-end',
      gap: 6,
    },
    trendBarTrack: {
      flex: 1,
      width: '70%',
      maxWidth: 18,
      backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : '#F1F5F9',
      borderRadius: 6,
      justifyContent: 'flex-end',
      overflow: 'hidden',
    },
    trendBarFill: {
      width: '100%',
      borderRadius: 6,
    },
    trendBarLabel: {
      fontSize: 10,
      fontWeight: '600',
      color: isDark ? '#A1A1AA' : '#64748B',
    },
    filterGroupLabel: {
      fontSize: 12,
      fontWeight: '700',
      color: isDark ? '#A1A1AA' : '#64748B',
      marginTop: 10,
      marginBottom: 8,
    },
    filterChipRow: {
      gap: 8,
      paddingBottom: 6,
    },
    filterChipWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginBottom: 8,
    },
    filterChip: {
      paddingHorizontal: 13,
      paddingVertical: 8,
      borderRadius: 14,
      backgroundColor: isDark ? '#1C1C1E' : '#F1F5F9',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.1)' : '#E2E8F0',
    },
    filterChipActive: {
      backgroundColor: colors.bluePrimary,
      borderColor: colors.bluePrimary,
    },
    filterChipText: {
      fontSize: 12.5,
      fontWeight: '700',
      color: isDark ? '#E4E4E7' : '#334155',
    },
    filterChipTextActive: {
      color: '#FFFFFF',
    },
    accountsHeaderActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    transferMiniPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: 12,
      backgroundColor: isDark ? 'rgba(37, 99, 235, 0.16)' : '#EFF6FF',
    },
    transferMiniPillText: {
      fontSize: 11.5,
      fontWeight: '700',
      color: colors.bluePrimary,
    },
    accountsStripScroll: {
      gap: 10,
      paddingTop: 10,
      paddingBottom: 2,
    },
    accountMiniCard: {
      width: 146,
      padding: 13,
      borderRadius: 20,
      backgroundColor: isDark ? '#000000' : '#FFFFFF',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.16)' : '#DCE3F0',
    },
    accountMiniTop: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 8,
    },
    accountMiniIconWrap: {
      width: 30,
      height: 30,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
    },
    accountMiniEmoji: {
      fontSize: 15,
    },
    accountMiniType: {
      fontSize: 9.5,
      fontWeight: '700',
      color: isDark ? '#71717A' : '#94A3B8',
      textTransform: 'uppercase',
    },
    accountMiniName: {
      fontSize: 13.5,
      fontWeight: '700',
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    accountMiniBalance: {
      fontSize: 15,
      fontWeight: '800',
      color: isDark ? '#F8FAFC' : '#0F172A',
      marginTop: 4,
    },
    accountMiniAddCard: {
      width: 78,
      borderRadius: 16,
      borderWidth: 1.5,
      borderStyle: 'dashed',
      borderColor: isDark ? 'rgba(59, 130, 246, 0.5)' : '#93C5FD',
      backgroundColor: isDark ? 'rgba(37, 99, 235, 0.08)' : '#EFF6FF',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
    },
    accountMiniAddText: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.bluePrimary,
    },
    emptyAccountsBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      marginTop: 10,
      paddingVertical: 12,
      borderRadius: 12,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: colors.bluePrimary,
    },
    emptyAccountsBtnText: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.bluePrimary,
    },
  });
