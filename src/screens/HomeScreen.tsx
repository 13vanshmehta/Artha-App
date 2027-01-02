import React, { useState, useCallback, useRef, useMemo, useEffect } from 'react';
import {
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
} from 'react-native';
import { BottomSheetModal } from '../components/common/BottomSheetModal';
import { AppIcon } from '../components/icons/AppIcon';
import { colors } from '../theme/colors';
import { AuthContext } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { HeaderButton, ScreenHeader } from '../components/common/ScreenHeader';
import { OverviewSkeleton } from '../components/common/OverviewSkeleton';
import { InsightsSkeleton, StillSkeletons } from '../components/common/Skeleton';
import { AccountsModal } from '../components/finance/AccountsModal';
import { TransactionActionMenuModal } from '../components/finance/TransactionActionMenuModal';
import {
  NotificationsModal,
  NotificationItem,
} from './NotificationsModal';
import { HistoryScreen } from './HistoryScreen';
import { notificationService } from '../services/notificationService';
import {
  Account,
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
import { BalanceOverviewCard, SegmentBar } from '../components/home/BalanceOverviewCard';
import { MonthSpendCard } from '../components/home/MonthSpendCard';
import { HomeMoreSheet } from '../components/home/HomeMoreSheet';
import { SearchAction, SearchPanel } from '../components/home/SearchPanel';
import { TRANSACTION_ROW_GAP, TransactionRow } from '../components/finance/TransactionRow';
import { MASKED_AMOUNT, useBalancesHidden } from '../services/balancePrivacy';
import { formatINR } from '../utils/rupees';
import { accountCardTint, getSegmentColors, getSurfaces } from '../theme/surfaces';
import { SpendGoalModal } from '../components/home/SpendGoalModal';
import { RecentActivityModal } from '../components/home/RecentActivityModal';
import { InsightsView } from '../components/home/InsightsView';
import { QrScannerModal } from '../components/groups/SocialScreens';
import {
  formatCurrentHeaderDate,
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
  onOpenAddTransaction?: (type?: TransactionType, date?: Date, accountId?: string) => void;
  /** Opens the screen a notification is about. Returns false if it has no destination. */
  onOpenNotificationActivity?: (payload: Record<string, unknown> | undefined) => boolean;
  onEditTransaction?: (transaction: Transaction) => void;
  onOpenCollaborativeSource?: (transaction: Transaction) => void;
  onOpenUserProfile?: (userId: string) => void;
  onOpenGroup?: (groupId: string) => void;
}

type HomeViewMode = 'overview' | 'insights';
type TimeRange = 'week' | 'month' | 'year';

const SWITCHER_WIDTH = 224;
const SWITCHER_PADDING = 3.5;
const SWITCHER_TAB_WIDTH = (SWITCHER_WIDTH - SWITCHER_PADDING * 2) / 2;

const EMPTY_TRANSACTIONS: Transaction[] = [];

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
  onOpenGroup,
}) => {
  const authContext = React.useContext(AuthContext);
  const isPhoneUnverified = Boolean(
    authContext?.user &&
      !authContext.user.phoneVerified &&
      !authContext.user.phoneVerifiedAt,
  );
  // Header photo: the signed-in user's avatar (initial if none or it fails to load).
  const headerAvatarUrl = _userAvatarUrl || authContext?.user?.avatarUrl || null;
  const { isDark } = useTheme();
  const styles = useMemo(() => createStyles(isDark), [isDark]);
  const surfaces = getSurfaces(isDark);
  const segmentColors = getSegmentColors(isDark);

  const [viewMode, setViewMode] = useState<HomeViewMode>('overview');
  const [pageHeights, setPageHeights] = useState<{ overview?: number; insights?: number }>({});
  const overviewHeightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (overviewHeightTimer.current) clearTimeout(overviewHeightTimer.current);
    },
    [],
  );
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
  const [moreSheetVisible, setMoreSheetVisible] = useState(false);
  const [balancesHidden] = useBalancesHidden();
  const openAccounts = useCallback(() => setAccountsModalVisible(true), []);
  /** Set while the All Transactions sheet is opened from one account's card. */
  const [historyAccountId, setHistoryAccountId] = useState<string | undefined>(undefined);
  const [historySearch, setHistorySearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const openAccountHistory = useCallback((account: { id: string }) => {
    setHistoryAccountId(account.id);
    setHistorySearch('');
    setAllExpensesModalVisible(true);
  }, []);
  const openHistorySearch = useCallback((text: string) => {
    setHistoryAccountId(undefined);
    setHistorySearch(text);
    setAllExpensesModalVisible(true);
  }, []);
  const openAllTransactions = useCallback(() => openHistorySearch(''), [openHistorySearch]);
  const closeAllTransactions = useCallback(() => {
    setAllExpensesModalVisible(false);
  }, []);
  const openInsights = useCallback(() => {
    setHasOpenedInsights(true);
    setViewMode('insights');
  }, []);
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

  const searchActions: SearchAction[] = [
    { label: 'Add expense', icon: 'Plus', keywords: 'new spend payment record transaction', run: () => onOpenAddTransaction?.(TransactionType.EXPENSE) },
    { label: 'Scan QR code', icon: 'QrCode', keywords: 'friend camera', run: () => setQrScannerOpen(true) },
    { label: 'Insights', icon: 'BarChart3', keywords: 'analytics charts reports categories', run: openInsights },
    { label: 'All transactions', icon: 'ReceiptText', keywords: 'history list', run: openAllTransactions },
    { label: 'Add income', icon: 'ArrowDownLeft', keywords: 'new salary received', run: () => onOpenAddTransaction?.(TransactionType.INCOME) },
    { label: 'Transfer between accounts', icon: 'ArrowLeftRight', keywords: 'move money self', run: () => onOpenAddTransaction?.(TransactionType.TRANSFER) },
    { label: 'Accounts', icon: 'Wallet', keywords: 'bank cash balance cards', run: openAccounts },
    { label: 'Monthly spend goal', icon: 'Flag', keywords: 'budget limit target', run: () => setSpendGoalModalVisible(true) },
    { label: 'Notifications', icon: 'Bell', keywords: 'alerts', run: () => setNotificationsModalVisible(true) },
    { label: 'PE Tracker', icon: 'Calendar', keywords: 'personal expense calendar day', run: () => onNavigateToTab?.('PE Tracker') },
    { label: 'Groups', icon: 'Users', keywords: 'split friends shared settle', run: () => onNavigateToTab?.('Groups') },
    { label: 'Settings', icon: 'Settings', keywords: 'account profile theme dark security', run: () => onNavigateToTab?.('Account') },
  ];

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
  // Last month's, drawn behind it to compare
  const [lastMonthTrend, setLastMonthTrend] = useState<Array<{ label: string; amount: number }>>(() => {
    const cached = queryClient.getEntry<AnalyticsChartsData>(['home-last-month-spend']);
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
    queryClient
      .fetchQuery<AnalyticsChartsData>(
        ['home-last-month-spend'],
        () => analyticsApi.getCharts({ period: 'LAST_MONTH' }),
        { staleTime: 60_000, force },
      )
      .then((charts) => {
        if (isMountedRef.current && Array.isArray(charts?.spendingTrend)) {
          setLastMonthTrend(charts.spendingTrend);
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
  const monthlySavingsRate =
    totalIncome > 0 ? Math.round(((totalIncome - totalExpenses) / totalIncome) * 100) : 0;
  const currentMonthShort = useMemo(() => {
    return new Intl.DateTimeFormat('en-US', { month: 'short' }).format(new Date());
  }, []);

  // Top Category Breakdowns from real backend data
  const categorySummary = useMemo(() => {
    // Only where money went: a category that got back more than it cost is left out.
    return (homeData?.topCategories ?? [])
      .filter((c) => Math.round(c.amount) > 0)
      .map((c) => ({
        category: c.category,
        amount: c.amount,
        percentage: c.percentage,
        color: c.color,
      }));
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
          <ScreenHeader
            style={styles.header}
            title={`Hi, ${displayName}`}
            eyebrow={formatCurrentHeaderDate()}
            avatar={{ url: headerAvatarUrl, name: displayName, onPress: () => onNavigateToTab?.('Account') }}
          >
            <HeaderButton icon="Search" label="Search" onPress={() => setSearchOpen(true)} />
            <HeaderButton
              icon="Bell"
              label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
              badge={unreadCount}
              onPress={() => setNotificationsModalVisible(true)}
            />
          </ScreenHeader>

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
                if (overviewHeightTimer.current) clearTimeout(overviewHeightTimer.current);
                if (h <= 0 || h === pageHeights.overview) return;
                const apply = () => setPageHeights((prev) => ({ ...prev, overview: h }));
                // The wallet changes height while it opens: re-render once, when it settles.
                if (pageHeights.overview === undefined) apply();
                else overviewHeightTimer.current = setTimeout(apply, 70);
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
                  <BalanceOverviewCard
                    totalBalance={netBalance}
                    accountCount={accountCount}
                    accounts={accounts}
                    segments={categorySummary}
                    income={totalIncome}
                    expenses={totalExpenses}
                    savingsRatePercent={monthlySavingsRate}
                    isDark={isDark}
                    replayKey={tabVisitCount + pullRefreshTick}
                    onPressAccounts={openAccounts}
                    onOpenAccountHistory={openAccountHistory}
                    onPressAddExpense={(accountId) =>
                      onOpenAddTransaction?.(TransactionType.EXPENSE, undefined, accountId)
                    }
                    onPressAddIncome={(accountId) =>
                      onOpenAddTransaction?.(TransactionType.INCOME, undefined, accountId)
                    }
                    onPressMore={() => setMoreSheetVisible(true)}
                    onPressSpent={openInsights}
                    onPressIncome={openInsights}
                  />

                  {/* First-run card when there is nothing to show yet */}
                  {!hasFinancialData && (
                    <View style={styles.emptyJourneyCard}>
                      <AppIcon name="ReceiptText" size={36} color={surfaces.ink} />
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
                        <AppIcon name="Plus" size={17} color={surfaces.onSolid} strokeWidth={2.5} />
                        <Text style={styles.firstTxBtnText}>Record First Transaction</Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  <MonthSpendCard
                    monthLabel={currentMonthShort}
                    expenses={totalExpenses}
                    monthSpendTrend={monthSpendTrend}
                    lastMonthTrend={lastMonthTrend}
                    recentTransactions={homeData?.recentTransactions ?? EMPTY_TRANSACTIONS}
                    spendGoalAnalysis={spendGoalAnalysis}
                    isDark={isDark}
                    onPressGoal={() => setSpendGoalModalVisible(true)}
                  />

                  {/* Where the money went: one bar and its legend */}
                  <TouchableOpacity
                    style={styles.cardContainer}
                    activeOpacity={0.85}
                    delayPressIn={0}
                    onPress={openInsights}
                    accessibilityRole="button"
                    accessibilityLabel="Spending by category, open insights"
                  >
                    <View style={styles.cardHeaderRow}>
                      <Text style={styles.cardSectionTitle}>Where it went</Text>
                      <AppIcon name="ChevronRight" size={18} color={surfaces.muted} />
                    </View>
                    {categorySummary.length > 0 ? (
                      <>
                        <SegmentBar segments={categorySummary} isDark={isDark} height={22} />
                        <View style={styles.legend}>
                          {categorySummary.map((cat, idx) => (
                            <View key={cat.category} style={styles.legendRow}>
                              <View
                                style={[
                                  styles.legendDot,
                                  { backgroundColor: segmentColors[idx % segmentColors.length] },
                                ]}
                              />
                              <Text style={styles.legendName} numberOfLines={1}>
                                {cat.category}
                              </Text>
                              <Text style={styles.legendPercent}>{Math.round(cat.percentage)}%</Text>
                              <Text style={styles.legendAmount}>₹{formatINR(cat.amount)}</Text>
                            </View>
                          ))}
                        </View>
                      </>
                    ) : (
                      <View style={styles.emptySectionBox}>
                        <AppIcon name="BarChart3" size={28} color={surfaces.muted} />
                        <Text style={styles.emptySectionText}>No category spending yet</Text>
                      </View>
                    )}
                  </TouchableOpacity>

                  {/* Every account with its balance */}
                  {accounts.length > 0 ? (
                    <View style={[styles.cardContainer, styles.accountsCard]}>
                      <View style={[styles.cardHeaderRow, styles.accountsHeader]}>
                        <Text style={styles.cardSectionTitle}>Your Accounts</Text>
                        <TouchableOpacity
                          style={styles.cardPill}
                          activeOpacity={0.7}
                          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                          onPress={openAccounts}
                          delayPressIn={0}
                          accessibilityRole="button"
                          accessibilityLabel="Manage accounts"
                        >
                          <Text style={styles.cardPillText}>Manage</Text>
                        </TouchableOpacity>
                      </View>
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
                        {accounts.map((acc, idx) => (
                          <TouchableOpacity
                            key={acc.id}
                            style={[styles.accountMiniCard, { backgroundColor: accountCardTint(idx).from }]}
                            activeOpacity={0.85}
                            onPress={openAccounts}
                            delayPressIn={0}
                            accessibilityRole="button"
                            accessibilityLabel={`${acc.name}, manage accounts`}
                          >
                            <Text style={[styles.accountMiniName, { color: accountCardTint(idx).ink }]} numberOfLines={2}>
                              {acc.name}
                            </Text>
                            <Text
                              style={[styles.accountMiniBalance, { color: accountCardTint(idx).ink }]}
                              numberOfLines={1}
                              adjustsFontSizeToFit
                            >
                              {balancesHidden
                                ? MASKED_AMOUNT
                                : `${acc.balance < 0 ? '−' : ''}₹${Math.abs(acc.balance).toLocaleString('en-IN')}`}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </ScrollView>
                    </View>
                  ) : null}

                  {/* Recent transactions: each one is its own bar, so no card around them */}
                  <View style={styles.recentSection}>
                    <View style={[styles.cardHeaderRow, styles.recentHeader]}>
                      <Text style={styles.cardSectionTitle}>Recent Transactions</Text>
                      <TouchableOpacity
                        style={[styles.cardPill, { backgroundColor: surfaces.control }]}
                        delayPressIn={0}
                        activeOpacity={0.7}
                        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                        onPress={() => setRecentActivityModalVisible(true)}
                        accessibilityRole="button"
                        accessibilityLabel="View all recent transactions"
                      >
                        <Text style={styles.cardPillText}>View all</Text>
                      </TouchableOpacity>
                    </View>
                    {recentTransactions.length > 0 ? (
                      recentTransactions.map((tx, idx) => (
                        <TransactionRow
                          key={tx.id || idx}
                          transaction={tx}
                          isDark={isDark}
                          onPress={setActionMenuTx}
                        />
                      ))
                    ) : (
                      <View style={styles.emptySectionBox}>
                        <AppIcon name="ReceiptText" size={28} color={surfaces.muted} />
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
                <StillSkeletons.Provider value>
                  <InsightsSkeleton period={timeRange} />
                </StillSkeletons.Provider>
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
                  onOpenAllTransactions={openAllTransactions}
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
        onClose={closeAllTransactions}
        height="88%"
        maxHeight="90%"
      >
        <HistoryScreen
          key={`${historyAccountId ?? 'all'}:${historySearch}`}
          initialAccountId={historyAccountId}
          initialSearch={historySearch}
          selectedDate={todayDate}
          embeddedInSheet
          initialShowAllDates
          onClose={closeAllTransactions}
          onEditTransaction={(tx) => {
            closeAllTransactions();
            onEditTransaction?.(tx);
          }}
        />
      </BottomSheetModal>

      {searchOpen ? (
        <SearchPanel
          isDark={isDark}
          userId={activeUserId}
          accounts={accounts}
          categories={homeData?.topCategories?.map((c) => c.category) ?? []}
          actions={searchActions}
          onClose={() => setSearchOpen(false)}
          onOpenTransaction={setActionMenuTx}
          onOpenAccount={openAccountHistory}
          onOpenGroup={onOpenGroup}
          onOpenPerson={onOpenUserProfile}
          onSeeAll={openHistorySearch}
        />
      ) : null}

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

      <HomeMoreSheet
        visible={moreSheetVisible}
        isDark={isDark}
        onClose={() => setMoreSheetVisible(false)}
        actions={[
          {
            label: 'Transfer money',
            hint: 'Move money between your accounts',
            icon: 'ArrowLeftRight',
            onPress: () => onOpenAddTransaction?.(TransactionType.TRANSFER),
          },
          {
            label: 'Scan QR code',
            hint: 'Add a friend from their Artha code',
            icon: 'QrCode',
            onPress: () => setQrScannerOpen(true),
          },
          {
            label: 'Accounts',
            hint: 'Add, rename or check balances',
            icon: 'Wallet',
            onPress: openAccounts,
          },
          {
            label: 'Refresh',
            hint: 'Get the latest numbers',
            icon: 'RotateCcw',
            onPress: handleRefresh,
          },
        ]}
      />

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

const createStyles = (isDark: boolean) => {
  const t = getSurfaces(isDark);
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: t.page },
    scrollContent: { paddingTop: 12, paddingBottom: 40 },
    slidingPagesTrack: { flexDirection: 'row' },
    slidingPageItem: { paddingHorizontal: 16 },
    bottomSpacer: { height: 96 },

    // Header
    header: { paddingHorizontal: 16, marginBottom: 16 },

    // Overview | Insights
    topSwitcherWrapper: { alignItems: 'center', marginBottom: 14, paddingHorizontal: 16 },
    topSwitcherPill: {
      flexDirection: 'row',
      alignItems: 'center',
      height: 44,
      borderRadius: 22,
      backgroundColor: t.control,
    },
    sliderIndicatorPill: {
      position: 'absolute',
      left: SWITCHER_PADDING,
      top: SWITCHER_PADDING,
      bottom: SWITCHER_PADDING,
      borderRadius: 19,
      backgroundColor: isDark ? '#35353A' : '#FFFFFF',
      shadowColor: '#17181A',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: isDark ? 0 : 0.1,
      shadowRadius: 5,
      elevation: isDark ? 0 : 2,
    },
    switcherOption: { alignItems: 'center', justifyContent: 'center', height: '100%', zIndex: 2 },
    switcherOptionText: { fontSize: 14, fontWeight: '600', color: t.muted },
    switcherOptionTextActive: { color: t.ink, fontWeight: '700' },

    // Cards
    cardContainer: {
      backgroundColor: t.card,
      borderRadius: 28,
      borderWidth: 1,
      borderColor: t.cardBorder,
      padding: 18,
      marginBottom: 14,
    },
    recentSection: { gap: TRANSACTION_ROW_GAP, marginTop: 6, marginBottom: 14 },
    recentHeader: { paddingHorizontal: 4, marginBottom: 2 },
    cardHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      minHeight: 34,
      marginBottom: 8,
    },
    cardSectionTitle: { fontSize: 18, fontWeight: '700', color: t.ink, letterSpacing: -0.4 },
    cardPill: {
      height: 34,
      borderRadius: 17,
      paddingHorizontal: 14,
      justifyContent: 'center',
      backgroundColor: t.panel,
    },
    cardPillText: { fontSize: 13.5, fontWeight: '600', color: t.ink },
    emptySectionBox: { paddingVertical: 18, alignItems: 'center', gap: 6 },
    emptySectionText: { fontSize: 14, color: t.muted },

    // Category legend
    legend: { marginTop: 10 },
    legendRow: { flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 34 },
    legendDot: { width: 11, height: 11, borderRadius: 6 },
    legendName: { flex: 1, fontSize: 15, color: t.ink },
    legendPercent: { fontSize: 14, color: t.muted, fontVariant: ['tabular-nums'] },
    legendAmount: {
      minWidth: 78,
      textAlign: 'right',
      fontSize: 15,
      fontWeight: '600',
      color: t.ink,
      fontVariant: ['tabular-nums'],
    },

    // Accounts
    accountsCard: { paddingHorizontal: 0 },
    accountsHeader: { paddingHorizontal: 18 },
    accountsStripScroll: { gap: 10, paddingHorizontal: 18 },
    accountMiniCard: { width: 152, height: 100, borderRadius: 20, padding: 14, justifyContent: 'space-between' },
    accountMiniName: { fontSize: 13.5, lineHeight: 18, fontWeight: '600', color: '#FFFFFF' },
    accountMiniBalance: {
      fontSize: 18,
      fontWeight: '700',
      letterSpacing: -0.3,
      color: '#FFFFFF',
      fontVariant: ['tabular-nums'],
    },

    // First run
    emptyJourneyCard: {
      backgroundColor: t.card,
      borderRadius: 28,
      borderWidth: 1,
      borderColor: t.cardBorder,
      padding: 22,
      marginBottom: 14,
      alignItems: 'center',
    },
    emptyJourneyTitle: {
      fontSize: 18,
      fontWeight: '700',
      letterSpacing: -0.4,
      color: t.ink,
      marginTop: 10,
      marginBottom: 6,
      textAlign: 'center',
    },
    emptyJourneySubtitle: { fontSize: 14, lineHeight: 20, color: t.muted, textAlign: 'center', marginBottom: 16 },
    firstTxBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      height: 50,
      borderRadius: 25,
      paddingHorizontal: 22,
      backgroundColor: t.solid,
    },
    firstTxBtnText: { fontSize: 15, fontWeight: '700', color: t.onSolid },

    // Errors
    errorContainer: {
      backgroundColor: t.card,
      borderRadius: 28,
      padding: 24,
      alignItems: 'center',
      marginBottom: 20,
    },
    errorTitle: { fontSize: 16, fontWeight: '700', color: t.ink, marginTop: 8, marginBottom: 4 },
    errorSubtitle: { fontSize: 14, color: t.muted, textAlign: 'center', marginBottom: 16 },
    retryBtn: {
      height: 46,
      borderRadius: 23,
      paddingHorizontal: 24,
      justifyContent: 'center',
      backgroundColor: t.solid,
    },
    retryBtnText: { color: t.onSolid, fontWeight: '700', fontSize: 15 },
    staleBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      backgroundColor: isDark ? 'rgba(245, 158, 11, 0.16)' : '#FEF3C7',
      borderRadius: 18,
      paddingVertical: 9,
      paddingHorizontal: 12,
      marginBottom: 12,
    },
    staleBannerText: { fontSize: 13, fontWeight: '600', color: isDark ? '#FBBF24' : '#92400E' },
  });
};
