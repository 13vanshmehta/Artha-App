import React, { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  RefreshControl,
  NativeSyntheticEvent,
  NativeScrollEvent,
} from 'react-native';
import { transactionMetaLine, transactionQuietBadges } from '../utils/refunds';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { BottomSheetModal } from '../components/common/BottomSheetModal';
import { AppIcon } from '../components/icons/AppIcon';
import { TrackerSkeleton } from '../components/common/Skeleton';
import { StaggerReveal } from '../components/common/StaggerReveal';
import { getCategoryIconConfig } from '../components/icons/categoryIcons';
import { colors } from '../theme/colors';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { HomeDashboardData, RecentDayGroup, Transaction, TransactionType } from '../api/types';
import { transactionsApi } from '../api/transactions';
import { analyticsApi } from '../api/analytics';
import { homeApi } from '../api/home';
import { queryClient } from '../state/queryClient';
import {
  formatCurrentHeaderDate,
  formatTransactionDateGroup,
  isSameLocalDay,
  startOfLocalDay,
  toLocalDateKey,
} from '../utils/date';
import { CalendarPickerModal } from '../components/common/CalendarPickerModal';
import { TransactionActionMenuModal } from '../components/finance/TransactionActionMenuModal';
import { HistoryScreen } from './HistoryScreen';

interface TrackerScreenProps {
  onRefresh?: () => Promise<void> | void;
  onScrollingChange?: (isScrolling: boolean) => void;
  onOpenAddTransaction?: (type?: TransactionType, date?: Date) => void;
  onEditTransaction?: (item: Transaction) => void;
  onDuplicateTransaction?: (item: Transaction) => void;
  onDeleteTransaction?: (id: string, merchant?: string) => Promise<void> | void;
  onOpenCollaborativeSource?: (item: Transaction) => void;
  /** Jump to this day (e.g. opened from a notification). A new `key` re-applies it. */
  focusRequest?: { date: Date; key: number } | null;
}

export const TrackerScreen: React.FC<TrackerScreenProps> = React.memo(({
  onRefresh,
  onScrollingChange,
  onOpenAddTransaction,
  onEditTransaction,
  onDuplicateTransaction,
  onDeleteTransaction,
  onOpenCollaborativeSource,
  focusRequest,
}) => {
  const { isDark, colors: themeColors } = useTheme();
  const { user } = useAuth();
  const styles = useMemo(() => createStyles(themeColors, isDark), [themeColors, isDark]);

  // Dynamic Current Date (Refreshes past midnight) & Calendar Selection
  const [todayDate, setTodayDate] = useState(() => startOfLocalDay());
  const [selectedDate, setSelectedDate] = useState(() => startOfLocalDay());
  const [calendarVisible, setCalendarVisible] = useState(false);

  const minJoinDate = useMemo(() => {
    if (user?.createdAt) {
      const parsed = new Date(user.createdAt);
      if (!Number.isNaN(parsed.getTime())) {
        const joinedDay = startOfLocalDay(parsed);
        return joinedDay.getTime() <= todayDate.getTime() ? joinedDay : todayDate;
      }
    }
    return todayDate;
  }, [user?.createdAt, todayDate]);

  // Opened from a notification: show the day the activity happened.
  useEffect(() => {
    if (!focusRequest) return;
    const day = startOfLocalDay(focusRequest.date);
    const today = startOfLocalDay();
    setSelectedDate(day.getTime() > today.getTime() ? today : day);
    setCalendarVisible(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest?.key]);

  useEffect(() => {
    // Check every minute if the calendar day rolled over
    const timer = setInterval(() => {
      const nextToday = startOfLocalDay();
      setTodayDate((prevToday) => {
        if (!isSameLocalDay(prevToday, nextToday)) {
          setSelectedDate((prevSelected) =>
            isSameLocalDay(prevSelected, prevToday) ? nextToday : prevSelected,
          );
          return nextToday;
        }
        return prevToday;
      });
    }, 60_000);
    return () => clearInterval(timer);
  }, []);

  const selectedDateHeader = useMemo(
    () => formatCurrentHeaderDate(selectedDate),
    [selectedDate],
  );

  // Server state: selected day transactions, whole-month totals & cached Home balance/limit
  const [dayGroups, setDayGroups] = useState<RecentDayGroup[]>([]);
  const [monthlyTotals, setMonthlyTotals] = useState<{ spent: number; income: number }>({
    spent: 0,
    income: 0,
  });
  const [homeOverview, setHomeOverview] = useState<HomeDashboardData | null>(
    () => queryClient.getEntry<HomeDashboardData>(['home'])?.data ?? null,
  );
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Search input state (debounced, local to 3-day dataset)
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // History / All Expenses Full Modal state
  const [historyModalVisible, setHistoryModalVisible] = useState(false);

  // Long-press Transaction Action Menu state
  const [actionMenuTx, setActionMenuTx] = useState<Transaction | null>(null);

  // Scroll idle timers for BottomTabBar auto-hide/show
  const scrollIdleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastOffsetY = useRef(0);

  const showBottomNav = useCallback(() => {
    if (scrollIdleTimer.current) clearTimeout(scrollIdleTimer.current);
    onScrollingChange?.(false);
  }, [onScrollingChange]);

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

  const isManualRefreshRef = useRef(false);

  // Fetch transactions for the selected date (default: Today)
  const fetchRecent = useCallback(
    async (refresh = false) => {
      if (refresh) {
        if (!isManualRefreshRef.current) setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setError(null);

      try {
        const dateKey = toLocalDateKey(selectedDate);
        const monthStart = new Date(
          selectedDate.getFullYear(),
          selectedDate.getMonth(),
          1,
        );
        const monthEnd = new Date(
          selectedDate.getFullYear(),
          selectedDate.getMonth() + 1,
          0,
        );

        const cachedHome = queryClient.getEntry<HomeDashboardData>(['home'])?.data ?? null;
        if (cachedHome) {
          setHomeOverview(cachedHome);
        }
        if (refresh || !cachedHome) {
          homeApi
            .getHomeData()
            .then((homeRes) => {
              if (homeRes) {
                setHomeOverview(homeRes);
                queryClient.setQueryData(['home'], homeRes);
              }
            })
            .catch(() => null);
        }

        const [res, summaryRes] = await Promise.all([
          transactionsApi.getTransactions({
            startDate: dateKey,
            endDate: dateKey,
            limit: 100,
            sort: 'date_desc',
          }),
          analyticsApi
            .getSummary({
              period: 'CUSTOM',
              startDate: toLocalDateKey(monthStart),
              endDate: toLocalDateKey(monthEnd),
            })
            .catch(() => null),
        ]);

        if (summaryRes) {
          setMonthlyTotals({
            spent: Math.max(0, summaryRes.netSpending || 0),
            income: summaryRes.income || 0,
          });
        }

        const items = res?.items || [];
        if (items.length === 0) {
          setDayGroups([]);
        } else {
          let spentTotal = 0;
          let incomeTotal = 0;
          items.forEach((tx) => {
            // Refunds reduce what was spent; they are not income.
            if (tx.type === TransactionType.EXPENSE) spentTotal += tx.amount;
            else if (tx.type === TransactionType.REFUND) spentTotal -= tx.amount;
            else if (tx.type === TransactionType.INCOME) incomeTotal += tx.amount;
          });
          setDayGroups([
            {
              date: dateKey,
              dateLabel: formatTransactionDateGroup(selectedDate.toISOString()),
              spentTotal: Math.max(0, Math.round(spentTotal * 100) / 100),
              incomeTotal,
              transactionCount: items.length,
              transactions: items,
            },
          ]);
        }
      } catch (err: any) {
        setError(err?.message || 'Unable to load transactions.');
      } finally {
        setIsLoading(false);
        if (!isManualRefreshRef.current) setIsRefreshing(false);
      }
    },
    [selectedDate],
  );

  useEffect(() => {
    fetchRecent();

    // Subscribe to queryClient cache invalidations on ['transactions'] and ['home']
    const unsubscribeTx = queryClient.subscribe(['transactions'], () => {
      fetchRecent(true);
    });
    const unsubscribeHome = queryClient.subscribe(['home'], () => {
      const next = queryClient.getEntry<HomeDashboardData>(['home'])?.data ?? null;
      if (next) setHomeOverview(next);
    });
    return () => {
      unsubscribeTx();
      unsubscribeHome();
    };
  }, [fetchRecent]);

  const handleRefresh = useCallback(async () => {
    isManualRefreshRef.current = true;
    setIsRefreshing(true);
    try {
      await Promise.allSettled([
        Promise.resolve(onRefresh?.()),
        fetchRecent(true),
      ]);
    } finally {
      isManualRefreshRef.current = false;
      setIsRefreshing(false);
    }
  }, [fetchRecent, onRefresh]);

  // Debounced search handler
  const handleSearchChange = (text: string) => {
    setSearchQuery(text);
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(() => {
      setDebouncedSearch(text.trim().toLowerCase());
    }, 250);
  };

  // Filter 3-day groups locally by search query
  const filteredDayGroups = useMemo(() => {
    if (!debouncedSearch) return dayGroups;

    return dayGroups
      .map((group) => {
        const matchingTx = group.transactions.filter((tx) => {
          const matchMerchant = (tx.merchant || '').toLowerCase().includes(debouncedSearch);
          const matchCategory = (tx.category || '').toLowerCase().includes(debouncedSearch);
          const matchNotes = (tx.notes || '').toLowerCase().includes(debouncedSearch);
          const matchAccount = (tx.accountName || '').toLowerCase().includes(debouncedSearch);
          return matchMerchant || matchCategory || matchNotes || matchAccount;
        });

        return {
          ...group,
          transactions: matchingTx,
        };
      })
      .filter((group) => group.transactions.length > 0);
  }, [dayGroups, debouncedSearch]);

  const totalTransactionCount = useMemo(() => {
    return dayGroups.reduce((acc, d) => acc + (d.transactions?.length || 0), 0);
  }, [dayGroups]);

  const canGoPrevDay = selectedDate.getTime() > minJoinDate.getTime();
  const canGoNextDay = selectedDate.getTime() < todayDate.getTime();

  const handlePrevDay = () => {
    if (!canGoPrevDay) return;
    setSelectedDate(
      new Date(
        selectedDate.getFullYear(),
        selectedDate.getMonth(),
        selectedDate.getDate() - 1,
      ),
    );
  };

  const handleNextDay = () => {
    if (!canGoNextDay) return;
    setSelectedDate(
      new Date(
        selectedDate.getFullYear(),
        selectedDate.getMonth(),
        selectedDate.getDate() + 1,
      ),
    );
  };

  // Derived metrics for the compact PE Tracker hero card
  const trackerHero = useMemo(() => {
    const isCurrentMonth =
      selectedDate.getFullYear() === todayDate.getFullYear() &&
      selectedDate.getMonth() === todayDate.getMonth();
    const isToday = isSameLocalDay(selectedDate, todayDate);
    const monthYearLabel = selectedDate
      .toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
      .toUpperCase();
    const dayShortLabel = isToday
      ? 'Today'
      : selectedDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

    const spent = Math.max(0, monthlyTotals.spent || 0);
    const income = Math.max(0, monthlyTotals.income || 0);
    const netFlow = income - spent;
    const spentPct = income > 0 ? Math.round((spent / income) * 100) : 0;
    const barPct = income > 0 ? Math.min(100, (spent / income) * 100) : 0;
    const savingsPct = income > 0 ? Math.round(((income - spent) / income) * 100) : 0;

    const daysInMonth = new Date(
      selectedDate.getFullYear(),
      selectedDate.getMonth() + 1,
      0,
    ).getDate();
    const daysElapsed = isCurrentMonth ? Math.max(1, todayDate.getDate()) : daysInMonth;
    const dailyAvg = Math.round(spent / daysElapsed);

    const selectedDaySpent = dayGroups.reduce(
      (acc, g) => acc + Math.max(0, g.spentTotal || 0),
      0,
    );

    const goal = homeOverview?.spendGoal ?? null;
    const hasLimit = Boolean(goal && goal.monthlyLimit > 0);
    const limitAmount = goal?.monthlyLimit ?? 0;
    const limitRemaining = hasLimit ? limitAmount - spent : 0;
    const limitUsedPct = hasLimit ? Math.min(100, Math.round((spent / limitAmount) * 100)) : 0;
    const hasNetBalance =
      typeof homeOverview?.accountSummary?.totalBalance === 'number' &&
      Number.isFinite(homeOverview.accountSummary.totalBalance);
    const netBalance = hasNetBalance
      ? homeOverview!.accountSummary.totalBalance
      : netFlow;
    const accountCount = homeOverview?.accountSummary?.accountCount ?? 0;

    const statusTone: 'good' | 'moderate' | 'warn' | 'over' | 'neutral' =
      income <= 0
        ? 'neutral'
        : spentPct >= 100
        ? 'over'
        : spentPct >= 70
        ? 'warn'
        : spentPct >= 40
        ? 'moderate'
        : 'good';

    const statusLabel =
      income <= 0
        ? `${totalTransactionCount} ${totalTransactionCount === 1 ? 'txn' : 'txns'} · ${dayShortLabel}`
        : `${spentPct}% spent`;

    return {
      isToday,
      monthYearLabel,
      monthShortLabel: selectedDate
        .toLocaleDateString('en-IN', { month: 'short' })
        .toUpperCase(),
      dayShortLabel,
      spent,
      income,
      netFlow,
      netBalance,
      hasNetBalance,
      accountCount,
      hasLimit,
      limitAmount,
      limitRemaining,
      barPct,
      dailyAvg,
      selectedDaySpent,
      statusTone,
      statusLabel,
    };
  }, [selectedDate, todayDate, monthlyTotals, homeOverview, dayGroups, totalTransactionCount]);

  const [heroSize, setHeroSize] = useState({ width: 358, height: 132 });

  return (
    <View style={styles.screen}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        onScroll={handleScroll}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            colors={[isDark ? '#F58A07' : colors.navyPrimary, colors.bluePrimary]}
            tintColor={isDark ? '#F58A07' : colors.navyPrimary}
            progressBackgroundColor={isDark ? '#000000' : '#FFFFFF'}
          />
        }
      >
        {/* ======================================================== */}
        {/* 1. HEADER                                                */}
        {/* ======================================================== */}
        <View style={styles.header}>
          <View>
            <Text style={styles.headerCaption}>PERSONAL FINANCE</Text>
            <Text style={styles.headerTitle}>PE Tracker</Text>
          </View>

          <TouchableOpacity
            style={styles.historyPill}
            activeOpacity={0.78}
            delayPressIn={0}
            onPress={() => setHistoryModalVisible(true)}
            accessibilityLabel="Open all transactions history"
            accessibilityRole="button"
          >
            <AppIcon
              name="ListChecks"
              size={15}
              color={isDark ? '#F9AB55' : colors.navyPrimary}
              strokeWidth={2.2}
            />
            <Text style={styles.historyPillText}>History</Text>
          </TouchableOpacity>
        </View>

        {/* ======================================================== */}
        {/* 2. COMPACT ROYAL NAVY / OLED SUMMARY HERO CARD           */}
        {/* ======================================================== */}
        <View
          style={styles.heroCard}
          onLayout={(e) => {
            const { width, height } = e.nativeEvent.layout;
            if (width > 0 && height > 0) {
              setHeroSize((prev) =>
                Math.abs(prev.width - width) < 1 && Math.abs(prev.height - height) < 1
                  ? prev
                  : { width, height },
              );
            }
          }}
        >
          <Svg
            width={heroSize.width}
            height={heroSize.height}
            style={styles.heroBgSvg}
            pointerEvents="none"
          >
            <Defs>
              <LinearGradient id="trackerHeroBase" x1="0%" y1="0%" x2="100%" y2="100%">
                <Stop offset="0%" stopColor={isDark ? '#050507' : '#031D44'} />
                <Stop offset="56%" stopColor={isDark ? '#09090B' : '#06356A'} />
                <Stop offset="100%" stopColor={isDark ? '#120C07' : '#084887'} />
              </LinearGradient>
              <RadialGradient id="trackerHeroGlow" cx="88%" cy="14%" r="60%">
                <Stop
                  offset="0%"
                  stopColor={isDark ? '#F58A07' : '#38BDF8'}
                  stopOpacity={isDark ? '0.18' : '0.24'}
                />
                <Stop offset="100%" stopColor="#000000" stopOpacity="0" />
              </RadialGradient>
            </Defs>
            <Rect x="0" y="0" width={heroSize.width} height={heroSize.height} fill="url(#trackerHeroBase)" />
            <Rect x="0" y="0" width={heroSize.width} height={heroSize.height} fill="url(#trackerHeroGlow)" />
          </Svg>

          {/* Compact Header: Month Spent + Status Pill */}
          <View style={styles.heroTopRow}>
            <View style={styles.heroMainBlock}>
              <Text style={styles.heroEyebrow}>
                {trackerHero.monthYearLabel} · SPENT
              </Text>
              <Text style={styles.heroMainValue} numberOfLines={1} adjustsFontSizeToFit>
                ₹{trackerHero.spent.toLocaleString('en-IN')}
              </Text>
            </View>
            <View
              style={[
                styles.heroBadge,
                trackerHero.statusTone === 'good'
                  ? styles.heroBadgeGood
                  : trackerHero.statusTone === 'moderate'
                  ? styles.heroBadgeModerate
                  : trackerHero.statusTone === 'warn'
                  ? styles.heroBadgeWarn
                  : trackerHero.statusTone === 'over'
                  ? styles.heroBadgeOver
                  : styles.heroBadgeNeutral,
              ]}
            >
              <View
                style={[
                  styles.heroBadgeDot,
                  {
                    backgroundColor:
                      trackerHero.statusTone === 'good'
                        ? '#FDE047'
                        : trackerHero.statusTone === 'moderate'
                        ? '#FBBF24'
                        : trackerHero.statusTone === 'warn'
                        ? '#F97316'
                        : trackerHero.statusTone === 'over'
                        ? '#FB7185'
                        : isDark
                        ? '#F9AB55'
                        : '#7DD3FC',
                  },
                ]}
              />
              <Text style={styles.heroBadgeText}>{trackerHero.statusLabel}</Text>
            </View>
          </View>

          {trackerHero.income > 0 ? (
            <View style={styles.heroProgressTrack}>
              <View
                style={[
                  styles.heroProgressFill,
                  {
                    width: `${trackerHero.barPct}%`,
                    backgroundColor:
                      trackerHero.statusTone === 'over'
                        ? '#FB7185'
                        : trackerHero.statusTone === 'warn'
                        ? '#F97316'
                        : trackerHero.statusTone === 'moderate'
                        ? '#FBBF24'
                        : '#FDE047',
                  },
                ]}
              />
            </View>
          ) : (
            <Text style={styles.heroPaceCaption}>
              ₹{trackerHero.dailyAvg.toLocaleString('en-IN')}/day avg
            </Text>
          )}

          <View style={styles.heroDivider} />

          {/* 3-Column Footer: Net Balance | Net Spent | Limit (or Income) */}
          <View style={styles.heroStatsRow}>
            <View style={styles.heroStatItem}>
              <Text style={styles.heroStatLabel} numberOfLines={1}>
                Net Balance
              </Text>
              <Text
                style={[
                  styles.heroStatValue,
                  trackerHero.netBalance < 0 ? styles.heroStatNegative : null,
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {trackerHero.netBalance < 0 ? '−' : ''}₹
                {Math.abs(trackerHero.netBalance).toLocaleString('en-IN')}
              </Text>
            </View>

            <View style={styles.heroStatDivider} />

            <View style={styles.heroStatItem}>
              <Text style={styles.heroStatLabel} numberOfLines={1}>
                Net Spent
              </Text>
              <Text
                style={[
                  styles.heroStatValue,
                  trackerHero.hasLimit && trackerHero.limitRemaining < 0
                    ? styles.heroStatNegative
                    : null,
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                ₹{trackerHero.spent.toLocaleString('en-IN')}
              </Text>
            </View>

            <View style={styles.heroStatDivider} />

            <TouchableOpacity
              style={styles.heroStatItem}
              delayPressIn={0}
              activeOpacity={0.75}
              onPress={() => setHistoryModalVisible(true)}
              accessibilityRole="button"
              accessibilityLabel={
                trackerHero.hasLimit
                  ? `Monthly spend limit ₹${trackerHero.limitAmount.toLocaleString('en-IN')}`
                  : `Monthly income ₹${trackerHero.income.toLocaleString('en-IN')}`
              }
            >
              <Text style={styles.heroStatLabel} numberOfLines={1}>
                {trackerHero.hasLimit ? 'Limit' : 'Income'}
              </Text>
              <Text
                style={[
                  styles.heroStatValue,
                  !trackerHero.hasLimit && styles.heroStatPositive,
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                ₹
                {(trackerHero.hasLimit
                  ? trackerHero.limitAmount
                  : trackerHero.income
                ).toLocaleString('en-IN')}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* ======================================================== */}
        {/* 3. PILL SEARCH BAR & + TRANSACTION BUTTON                */}
        {/* ======================================================== */}
        <View style={styles.actionRow}>
          <View style={styles.searchBar}>
            <TextInput
              style={styles.searchInput}
              placeholder="Search this day..."
              placeholderTextColor={isDark ? 'rgba(255, 255, 255, 0.55)' : '#8E99A9'}
              value={searchQuery}
              onChangeText={handleSearchChange}
            />
            {searchQuery.length > 0 ? (
              <TouchableOpacity
                onPress={() => handleSearchChange('')}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                delayPressIn={0}
              >
                <AppIcon name="X" size={16} color={isDark ? 'rgba(255, 255, 255, 0.65)' : '#64748B'} />
              </TouchableOpacity>
            ) : (
              <AppIcon
                name="Search"
                size={17}
                color={isDark ? 'rgba(255, 255, 255, 0.65)' : '#7C8798'}
              />
            )}
          </View>

          <TouchableOpacity
            style={styles.addBtn}
            activeOpacity={0.85}
            delayPressIn={0}
            onPress={() => onOpenAddTransaction?.(TransactionType.EXPENSE, selectedDate)}
            accessibilityLabel="Add transaction"
          >
            <AppIcon
              name="Plus"
              size={16}
              color={isDark ? '#F9AB55' : colors.navyPrimary}
              strokeWidth={2.5}
            />
            <Text style={styles.addBtnText}>Transaction</Text>
          </TouchableOpacity>
        </View>

        {/* ======================================================== */}
        {/* 4. INLINE DATE NAVIGATION BAR (IN PLACE OF 2 BOXES)      */}
        {/* ======================================================== */}
        <View style={styles.dateNavBar}>
          <TouchableOpacity
            style={[styles.dateNavArrow, !canGoPrevDay && styles.dateNavArrowDisabled]}
            onPress={handlePrevDay}
            disabled={!canGoPrevDay}
            activeOpacity={0.7}
            delayPressIn={0}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityLabel="Previous day"
          >
            <AppIcon
              name="ChevronLeft"
              size={18}
              color={
                canGoPrevDay
                  ? isDark
                    ? '#FFFFFF'
                    : colors.navyDeep
                  : isDark
                  ? '#3F3F46'
                  : '#CBD5E1'
              }
            />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.dateNavCenter}
            onPress={() => setCalendarVisible(true)}
            activeOpacity={0.75}
            delayPressIn={0}
            accessibilityLabel="Choose date from calendar"
          >
            <AppIcon
              name="Calendar"
              size={15}
              color={isDark ? '#F58A07' : colors.navyPrimary}
            />
            <Text style={styles.dateNavText} numberOfLines={1}>
              {selectedDateHeader}
            </Text>
            <AppIcon
              name="ChevronDown"
              size={14}
              color={isDark ? '#A1A1AA' : colors.textSecondary}
            />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.dateNavArrow, !canGoNextDay && styles.dateNavArrowDisabled]}
            onPress={handleNextDay}
            disabled={!canGoNextDay}
            activeOpacity={0.7}
            delayPressIn={0}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityLabel="Next day"
          >
            <AppIcon
              name="ChevronRight"
              size={18}
              color={
                canGoNextDay
                  ? isDark
                    ? '#FFFFFF'
                    : colors.navyDeep
                  : isDark
                  ? '#3F3F46'
                  : '#CBD5E1'
              }
            />
          </TouchableOpacity>
        </View>

        {/* ======================================================== */}
        {/* 4. SELECTED DAY TRANSACTIONS LIST (MAX 6)                */}
        {/* ======================================================== */}
        {isLoading || isRefreshing ? (
          <TrackerSkeleton />
        ) : error ? (
          <View style={styles.centerContainer}>
            <AppIcon name="CircleAlert" size={36} color="#EF4444" />
            <Text style={styles.errorTitle}>Unable to load transactions</Text>
            <Text style={styles.errorSubtitle}>{error}</Text>
            <TouchableOpacity style={styles.retryBtn} delayPressIn={0} onPress={() => fetchRecent(false)}>
              <Text style={styles.retryBtnText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : totalTransactionCount === 0 ? (
          <View style={styles.emptyContainer}>
            <AppIcon name="ReceiptText" size={44} color={isDark ? '#3F3F46' : '#CBD5E1'} />
            <Text style={styles.emptyTitle}>No transactions on this day</Text>
            <Text style={styles.emptySubtitle}>
              Tap "+ Transaction" above to record an expense, income, transfer, refund/cashback or adjustment.
            </Text>
          </View>
        ) : filteredDayGroups.length === 0 ? (
          <View style={styles.emptyContainer}>
            <AppIcon name="Search" size={38} color="#94A3B8" />
            <Text style={styles.emptyTitle}>No results found</Text>
            <Text style={styles.emptySubtitle}>
              No transactions match "{debouncedSearch}" on this day.
            </Text>
          </View>
        ) : (
          <View style={styles.transactionsContainer}>
            {filteredDayGroups.map((group, groupIdx) => {
              return (
              <StaggerReveal key={group.date || group.dateLabel} index={groupIdx} style={styles.daySection}>
                {/* Daily Header Summary */}
                <View style={styles.dayHeaderRow}>
                  <Text style={styles.dayLabel}>{group.dateLabel.toUpperCase()}</Text>
                  <Text style={styles.daySpentTotal}>
                    {group.spentTotal > 0
                      ? `₹${group.spentTotal.toLocaleString('en-IN')} spent`
                      : group.incomeTotal > 0
                      ? `+₹${group.incomeTotal.toLocaleString('en-IN')} income`
                      : '₹0'}
                  </Text>
                </View>

                {/* Individual Rounded Transaction Cards (matching TrackerTabSkeleton) */}
                <View style={styles.txCardsList}>
                  {group.transactions.map((tx) => {
                    const catConfig = getCategoryIconConfig(tx.category, isDark);
                    const isIncome =
                      tx.type === TransactionType.INCOME || tx.type === TransactionType.REFUND ||
                      tx.type === TransactionType.REIMBURSEMENT || tx.type === TransactionType.CASHBACK;
                    const isTransfer = tx.type === TransactionType.TRANSFER;

                    return (
                      <TouchableOpacity
                        key={tx.id}
                        style={styles.txCard}
                        activeOpacity={0.85}
                        delayPressIn={0}
                        onLongPress={() => setActionMenuTx(tx)}
                        delayLongPress={320}
                      >
                        <View
                          style={[
                            styles.catIconCircle,
                            { backgroundColor: catConfig.backgroundColor },
                          ]}
                        >
                          <AppIcon
                            name={catConfig.iconName}
                            size={18}
                            color={catConfig.iconColor}
                          />
                        </View>

                        <View style={styles.txMain}>
                          <Text style={styles.txMerchant} numberOfLines={1}>
                            {tx.merchant || tx.category}
                          </Text>
                          <Text style={styles.txMeta} numberOfLines={1}>
                            {transactionMetaLine(tx, {
                              title: tx.merchant || tx.category,
                              showAccount: true,
                              showNotes: true,
                            })}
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

                        <View style={styles.txRight}>
                          <Text
                            style={[
                              styles.txAmount,
                              isIncome
                                ? styles.txAmountIncome
                                : isTransfer
                                ? styles.txAmountTransfer
                                : styles.txAmountExpense,
                            ]}
                          >
                            ₹{tx.amount.toLocaleString('en-IN')}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </StaggerReveal>
              );
            })}
          </View>
        )}

        <View style={styles.bottomSpacer} />
      </ScrollView>

      {/* Header Calendar Date Picker Modal (lazy-mounted) */}
      {calendarVisible ? (
        <CalendarPickerModal
          visible={calendarVisible}
          selectedDate={selectedDate}
          minDate={minJoinDate}
          maxDate={todayDate}
          onSelectDate={(date) => setSelectedDate(startOfLocalDay(date))}
          onClose={() => setCalendarVisible(false)}
        />
      ) : null}

      {/* Long-Press Transaction Action Menu (lazy-mounted) */}
      {actionMenuTx ? (
        <TransactionActionMenuModal
          transaction={actionMenuTx}
          onClose={() => setActionMenuTx(null)}
          onEdit={onEditTransaction}
          onDuplicate={onDuplicateTransaction}
          onDelete={
            onDeleteTransaction
              ? (tx) => onDeleteTransaction(tx.id, tx.merchant || undefined)
              : undefined
          }
          onOpenCollaborativeSource={onOpenCollaborativeSource}
        />
      ) : null}

      {/* Dedicated All Transactions Sheet (matches 88% bottom-sheet format across the app) */}
      <BottomSheetModal
        visible={historyModalVisible}
        onClose={() => setHistoryModalVisible(false)}
        height="88%"
        maxHeight="90%"
      >
        <HistoryScreen
          selectedDate={selectedDate}
          embeddedInSheet
          onDateChange={(date) => setSelectedDate(startOfLocalDay(date))}
          onClose={() => setHistoryModalVisible(false)}
          onEditTransaction={(tx) => {
            setHistoryModalVisible(false);
            onEditTransaction?.(tx);
          }}
          onDuplicateTransaction={(tx) => {
            setHistoryModalVisible(false);
            onDuplicateTransaction?.(tx);
          }}
          onDeleteTransaction={onDeleteTransaction}
          onOpenCollaborativeSource={(tx) => {
            setHistoryModalVisible(false);
            onOpenCollaborativeSource?.(tx);
          }}
        />
      </BottomSheetModal>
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
      paddingHorizontal: 16,
      paddingTop: 12,
      paddingBottom: 40,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 16,
      paddingHorizontal: 2,
    },
    headerCaption: {
      fontSize: 11,
      fontWeight: '700',
      color: isDark ? 'rgba(255, 255, 255, 0.56)' : '#64748B',
      letterSpacing: 1.1,
      marginBottom: 3,
    },
    headerTitle: {
      fontSize: 27,
      fontWeight: '900',
      color: isDark ? '#FFFFFF' : '#031D44',
      letterSpacing: -0.6,
    },
    historyPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      height: 36,
      paddingHorizontal: 14,
      borderRadius: 999,
      backgroundColor: isDark ? '#000000' : '#EDF3FA',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(245, 138, 7, 0.4)' : '#CFE0F2',
      shadowColor: isDark ? '#000000' : colors.navyPrimary,
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: isDark ? 0 : 0.1,
      shadowRadius: 8,
      elevation: isDark ? 0 : 2,
    },
    historyPillText: {
      fontSize: 13,
      fontWeight: '700',
      color: isDark ? '#F9AB55' : colors.navyPrimary,
    },
    heroCard: {
      borderRadius: 20,
      paddingHorizontal: 16,
      paddingVertical: 13,
      marginBottom: 14,
      overflow: 'hidden',
      position: 'relative',
      borderWidth: isDark ? 1 : 0,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.20)' : 'transparent',
      shadowColor: isDark ? '#000000' : '#031D44',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: isDark ? 0.3 : 0.18,
      shadowRadius: 14,
      elevation: isDark ? 0 : 4,
    },
    heroBgSvg: {
      position: 'absolute',
      top: 0,
      left: 0,
    },
    heroTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
    },
    heroMainBlock: {
      flex: 1,
      minWidth: 0,
    },
    heroEyebrow: {
      fontSize: 9.5,
      fontWeight: '800',
      letterSpacing: 1.0,
      color: 'rgba(255, 255, 255, 0.62)',
      marginBottom: 2,
    },
    heroBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: 999,
      borderWidth: 1,
    },
    heroBadgeGood: {
      backgroundColor: 'rgba(253, 224, 71, 0.16)',
      borderColor: 'rgba(253, 224, 71, 0.38)',
    },
    heroBadgeModerate: {
      backgroundColor: 'rgba(251, 191, 36, 0.18)',
      borderColor: 'rgba(251, 191, 36, 0.42)',
    },
    heroBadgeWarn: {
      backgroundColor: 'rgba(249, 115, 22, 0.2)',
      borderColor: 'rgba(249, 115, 22, 0.44)',
    },
    heroBadgeOver: {
      backgroundColor: 'rgba(244, 63, 94, 0.2)',
      borderColor: 'rgba(251, 113, 133, 0.45)',
    },
    heroBadgeNeutral: {
      backgroundColor: 'rgba(255, 255, 255, 0.1)',
      borderColor: 'rgba(255, 255, 255, 0.18)',
    },
    heroBadgeDot: {
      width: 5.5,
      height: 5.5,
      borderRadius: 3,
    },
    heroBadgeText: {
      fontSize: 10.5,
      fontWeight: '700',
      color: '#FFFFFF',
    },
    heroMainValue: {
      fontSize: 23,
      fontWeight: '900',
      color: '#FFFFFF',
      letterSpacing: -0.6,
      fontVariant: ['tabular-nums'],
    },
    heroProgressTrack: {
      height: 4,
      borderRadius: 999,
      backgroundColor: 'rgba(255, 255, 255, 0.14)',
      overflow: 'hidden',
      marginTop: 9,
    },
    heroProgressFill: {
      height: '100%',
      borderRadius: 999,
    },
    heroPaceCaption: {
      marginTop: 4,
      fontSize: 10.5,
      fontWeight: '600',
      color: 'rgba(255, 255, 255, 0.65)',
      fontVariant: ['tabular-nums'],
    },
    heroDivider: {
      height: 1,
      backgroundColor: 'rgba(255, 255, 255, 0.12)',
      marginVertical: 10,
    },
    heroStatsRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    heroStatItem: {
      flex: 1,
      alignItems: 'flex-start',
      paddingHorizontal: 2,
    },
    heroStatDivider: {
      width: 1,
      height: 24,
      backgroundColor: 'rgba(255, 255, 255, 0.12)',
      marginHorizontal: 10,
    },
    heroStatLabel: {
      fontSize: 10,
      fontWeight: '600',
      color: 'rgba(255, 255, 255, 0.6)',
      marginBottom: 1,
    },
    heroStatValue: {
      fontSize: 13.5,
      fontWeight: '800',
      color: '#FFFFFF',
      fontVariant: ['tabular-nums'],
    },
    heroStatPositive: {
      color: '#6EE7B7',
    },
    heroStatNegative: {
      color: '#FDA4AF',
    },
    dateNavBar: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'center',
      maxWidth: '88%',
      backgroundColor: isDark ? '#0A0A0C' : '#FFFFFF',
      borderRadius: 999,
      height: 48,
      paddingHorizontal: 6,
      gap: 2,
      marginBottom: 16,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.20)' : '#DCE3F0',
      shadowColor: isDark ? '#000000' : '#031D44',
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: isDark ? 0 : 0.06,
      shadowRadius: 8,
      elevation: isDark ? 0 : 2,
    },
    dateNavArrow: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#F3F6FC',
    },
    dateNavArrowDisabled: {
      opacity: 0.45,
    },
    dateNavCenter: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 1,
      gap: 5,
      paddingHorizontal: 6,
      paddingVertical: 8,
    },
    dateNavText: {
      fontSize: 12.5,
      fontWeight: '700',
      color: isDark ? '#FFFFFF' : '#031D44',
    },
    actionRow: {
      flexDirection: 'row',
      gap: 10,
      marginBottom: 16,
      alignItems: 'center',
    },
    searchBar: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: isDark ? '#0A0A0C' : '#FFFFFF',
      borderRadius: 999,
      paddingHorizontal: 16,
      height: 48,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.20)' : '#DCE3F0',
      shadowColor: isDark ? '#000000' : '#031D44',
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: isDark ? 0 : 0.05,
      shadowRadius: 8,
      elevation: isDark ? 0 : 2,
      gap: 10,
    },
    searchInput: {
      flex: 1,
      fontSize: 13.5,
      color: isDark ? '#FFFFFF' : '#031D44',
      padding: 0,
    },
    addBtn: {
      height: 48,
      paddingHorizontal: 16,
      borderRadius: 999,
      backgroundColor: isDark ? '#000000' : '#EDF3FA',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(245, 138, 7, 0.4)' : '#CFE0F2',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      shadowColor: isDark ? '#000000' : colors.navyPrimary,
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: isDark ? 0 : 0.1,
      shadowRadius: 8,
      elevation: isDark ? 0 : 2,
    },
    addBtnText: {
      fontSize: 13.5,
      fontWeight: '700',
      color: isDark ? '#F9AB55' : colors.navyPrimary,
    },
    transactionsContainer: {
      marginTop: 2,
    },
    daySection: {
      marginBottom: 16,
    },
    dayHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 8,
      paddingHorizontal: 4,
    },
    dayLabel: {
      fontSize: 11,
      fontWeight: '800',
      letterSpacing: 1.0,
      color: isDark ? 'rgba(255, 255, 255, 0.56)' : '#64748B',
    },
    daySpentTotal: {
      fontSize: 11.5,
      fontWeight: '700',
      color: isDark ? 'rgba(255, 255, 255, 0.45)' : '#64748B',
      fontVariant: ['tabular-nums'],
    },
    txCardsList: {
      gap: 10,
    },
    txCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      padding: 14,
      backgroundColor: isDark ? '#0D0D0D' : '#FFFFFF',
      borderRadius: 16,
      borderWidth: isDark ? 1 : 0,
      borderColor: isDark ? '#1C1C1C' : 'transparent',
    },
    catIconCircle: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
    },
    txMain: {
      flex: 1,
      minWidth: 0,
      justifyContent: 'center',
    },
    txMerchant: {
      fontSize: 14.5,
      fontWeight: '700',
      color: isDark ? '#FFFFFF' : '#031D44',
      marginBottom: 2,
    },
    txMeta: {
      fontSize: 11.5,
      color: isDark ? 'rgba(255, 255, 255, 0.56)' : '#64748B',
    },
    txRight: {
      alignItems: 'flex-end',
      justifyContent: 'center',
      marginLeft: 8,
      flexShrink: 0,
    },
    txAmount: {
      fontSize: 14.5,
      fontWeight: '800',
      fontVariant: ['tabular-nums'],
    },
    txAmountExpense: {
      color: isDark ? '#FFFFFF' : '#031D44',
    },
    txAmountIncome: {
      color: '#16A34A',
    },
    txAmountTransfer: {
      color: isDark ? '#F58A07' : colors.navyPrimary,
    },
    txActionsRow: {
      flexDirection: 'row',
      gap: 8,
    },
    actionBtn: {
      padding: 2,
    },
    viewAllRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 13,
      borderRadius: 999,
      backgroundColor: isDark ? '#0A0A0C' : '#FFFFFF',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.20)' : '#DCE3F0',
      marginTop: 6,
    },
    viewAllText: {
      fontSize: 13.5,
      fontWeight: '700',
      color: isDark ? '#F58A07' : colors.navyPrimary,
    },
    centerContainer: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 50,
    },
    loadingText: {
      marginTop: 10,
      fontSize: 13,
      color: isDark ? '#A1A1AA' : '#64748B',
    },
    errorTitle: {
      fontSize: 15,
      fontWeight: '700',
      color: isDark ? '#FFFFFF' : '#031D44',
      marginTop: 10,
      marginBottom: 4,
    },
    errorSubtitle: {
      fontSize: 12,
      color: isDark ? 'rgba(255, 255, 255, 0.56)' : '#64748B',
      marginBottom: 12,
    },
    retryBtn: {
      backgroundColor: isDark ? '#F58A07' : colors.navyPrimary,
      paddingHorizontal: 20,
      paddingVertical: 9,
      borderRadius: 999,
    },
    retryBtnText: {
      color: isDark ? '#000000' : '#FFFFFF',
      fontSize: 13,
      fontWeight: '800',
    },
    emptyContainer: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 60,
      paddingHorizontal: 30,
    },
    emptyTitle: {
      fontSize: 16,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#031D44',
      marginTop: 12,
      marginBottom: 4,
    },
    emptySubtitle: {
      fontSize: 12.5,
      color: isDark ? 'rgba(255, 255, 255, 0.56)' : '#64748B',
      textAlign: 'center',
      lineHeight: 18,
    },
    bottomSpacer: {
      height: 60,
    },
  });
