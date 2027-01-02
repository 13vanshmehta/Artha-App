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
import { daySpendTotals } from '../utils/daySpend';
import { BottomSheetModal } from '../components/common/BottomSheetModal';
import { AppIcon } from '../components/icons/AppIcon';
import { TrackerSkeleton } from '../components/common/Skeleton';
import { StaggerReveal } from '../components/common/StaggerReveal';
import { HeaderButton, ScreenHeader } from '../components/common/ScreenHeader';
import { TRANSACTION_ROW_GAP, TransactionRow } from '../components/finance/TransactionRow';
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
import { formatINR } from '../utils/rupees';
import { getSurfaces } from '../theme/surfaces';
import { MASKED_AMOUNT, useBalancesHidden } from '../services/balancePrivacy';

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
  const { isDark } = useTheme();
  const { user } = useAuth();
  const styles = useMemo(() => createStyles(isDark), [isDark]);
  const surfaces = getSurfaces(isDark);
  const [balancesHidden] = useBalancesHidden();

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
          const { spentTotal, incomeTotal } = daySpendTotals(items);
          setDayGroups([
            {
              date: dateKey,
              dateLabel: formatTransactionDateGroup(selectedDate.toISOString()),
              spentTotal,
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
      .toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
    const dayShortLabel = isToday
      ? 'Today'
      : selectedDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

    const spent = Math.max(0, monthlyTotals.spent || 0);
    const income = Math.max(0, monthlyTotals.income || 0);
    const netFlow = income - spent;
    const spentPct = income > 0 ? Math.round((spent / income) * 100) : 0;
    const barPct = income > 0 ? Math.min(100, (spent / income) * 100) : 0;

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

  const tone = trackerHero.statusTone;
  const toneFill = tone === 'over' || tone === 'warn' ? surfaces.coral : tone === 'moderate' ? surfaces.yellow : surfaces.green;
  const toneInk = tone === 'over' || tone === 'warn' ? surfaces.coral : tone === 'moderate' ? surfaces.ink : surfaces.green;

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
            colors={[surfaces.ink]}
            tintColor={surfaces.muted}
            progressBackgroundColor={isDark ? '#000000' : '#FFFFFF'}
          />
        }
      >
        {/* ======================================================== */}
        {/* 1. HEADER                                                */}
        {/* ======================================================== */}
        <ScreenHeader
          style={styles.header}
          title="PE Tracker"
          eyebrow="Personal expenses"
        >
          <HeaderButton
            icon="ReceiptText"
            text="History"
            small
            label="Open all transactions history"
            onPress={() => setHistoryModalVisible(true)}
          />
        </ScreenHeader>

        {/* ======================================================== */}
        {/* 2. MONTH SUMMARY                                         */}
        {/* ======================================================== */}
        <View style={styles.heroCard}>
          <Text style={styles.heroEyebrow}>Spent in {trackerHero.monthYearLabel}</Text>
          <Text style={styles.heroMainValue} numberOfLines={1} adjustsFontSizeToFit>
            ₹{trackerHero.spent.toLocaleString('en-IN')}
          </Text>
          <Text style={styles.heroCaption}>
            {trackerHero.income > 0 ? (
              <>
                <Text style={[styles.heroCaptionStrong, { color: toneInk }]}>
                  {Math.round((trackerHero.spent / trackerHero.income) * 100)}%
                </Text>{' '}
                of this month's income
              </>
            ) : (
              <>
                <Text style={styles.heroCaptionStrong}>₹{trackerHero.dailyAvg.toLocaleString('en-IN')}</Text> a day on
                average
              </>
            )}
          </Text>

          {trackerHero.income > 0 ? (
            <View style={styles.heroProgressTrack}>
              <View
                style={[styles.heroProgressFill, { width: `${trackerHero.barPct}%`, backgroundColor: toneFill }]}
              />
            </View>
          ) : null}

          <View style={styles.heroPanel}>
            <View style={styles.heroStatItem}>
              <Text style={styles.heroStatLabel}>Balance</Text>
              <Text style={styles.heroStatValue} numberOfLines={1} adjustsFontSizeToFit>
                {balancesHidden
                  ? MASKED_AMOUNT
                  : `${trackerHero.netBalance < 0 ? '−' : ''}₹${formatINR(trackerHero.netBalance)}`}
              </Text>
            </View>
            <View style={styles.heroStatDivider} />
            <View style={styles.heroStatItem}>
              <Text style={styles.heroStatLabel}>Income</Text>
              <Text style={styles.heroStatValue} numberOfLines={1} adjustsFontSizeToFit>
                ₹{trackerHero.income.toLocaleString('en-IN')}
              </Text>
            </View>
            {trackerHero.hasLimit ? (
              <>
                <View style={styles.heroStatDivider} />
                <View style={styles.heroStatItem}>
                  <Text style={styles.heroStatLabel}>{trackerHero.limitRemaining < 0 ? 'Over limit' : 'Limit left'}</Text>
                  <Text
                    style={[styles.heroStatValue, trackerHero.limitRemaining < 0 && { color: surfaces.coral }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                  >
                    ₹{Math.abs(trackerHero.limitRemaining).toLocaleString('en-IN')}
                  </Text>
                </View>
              </>
            ) : null}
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
              color={surfaces.onSolid}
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
                  ? surfaces.ink
                  : surfaces.muted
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
              color={surfaces.ink}
            />
            <Text style={styles.dateNavText} numberOfLines={1}>
              {selectedDateHeader}
            </Text>
            <AppIcon
              name="ChevronDown"
              size={14}
              color={surfaces.muted}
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
                  ? surfaces.ink
                  : surfaces.muted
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
                  <Text style={styles.dayLabel}>{group.dateLabel}</Text>
                  <Text style={styles.daySpentTotal}>
                    {group.spentTotal > 0
                      ? `₹${group.spentTotal.toLocaleString('en-IN')} spent`
                      : group.incomeTotal > 0
                      ? `+₹${group.incomeTotal.toLocaleString('en-IN')} income`
                      : '₹0'}
                  </Text>
                </View>

                <View style={styles.txCardsList}>
                  {group.transactions.map((tx) => (
                    <TransactionRow
                      key={tx.id}
                      transaction={tx}
                      isDark={isDark}
                      onPress={setActionMenuTx}
                      timeOnly
                    />
                  ))}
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

const createStyles = (isDark: boolean) => {
  const t = getSurfaces(isDark);
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: t.page },
    scrollContent: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 40 },
    header: { marginBottom: 16 },

    // Month summary
    heroCard: {
      backgroundColor: t.card,
      borderRadius: 28,
      borderWidth: 1,
      borderColor: t.cardBorder,
      padding: 10,
      paddingTop: 18,
      marginBottom: 14,
    },
    heroEyebrow: { fontSize: 15, fontWeight: '600', color: t.muted, textAlign: 'center' },
    heroMainValue: {
      marginTop: 3,
      fontSize: 34,
      lineHeight: 42,
      fontWeight: '700',
      letterSpacing: -0.9,
      color: t.ink,
      textAlign: 'center',
      fontVariant: ['tabular-nums'],
    },
    heroCaption: { marginTop: 2, fontSize: 14, lineHeight: 20, color: t.muted, textAlign: 'center' },
    heroCaptionStrong: { fontWeight: '700', color: t.ink },
    heroProgressTrack: {
      height: 12,
      borderRadius: 6,
      marginTop: 14,
      marginHorizontal: 8,
      backgroundColor: t.track,
      overflow: 'hidden',
    },
    heroProgressFill: { height: '100%', borderRadius: 6 },
    heroPanel: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: 16,
      paddingVertical: 13,
      paddingHorizontal: 6,
      borderRadius: 20,
      backgroundColor: t.panel,
    },
    heroStatItem: { flex: 1, alignItems: 'center', paddingHorizontal: 6 },
    heroStatDivider: { width: 1, height: 30, backgroundColor: t.hairline },
    heroStatLabel: { fontSize: 13, color: t.muted, marginBottom: 2 },
    heroStatValue: { fontSize: 16, fontWeight: '700', color: t.ink, fontVariant: ['tabular-nums'] },

    // Search, add, day picker
    actionRow: { flexDirection: 'row', gap: 10, marginBottom: 12, alignItems: 'center' },
    searchBar: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      height: 50,
      borderRadius: 25,
      paddingHorizontal: 18,
      backgroundColor: t.control,
    },
    searchInput: { flex: 1, minWidth: 0, fontSize: 15, color: t.ink, padding: 0 },
    addBtn: {
      height: 50,
      borderRadius: 25,
      paddingHorizontal: 18,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      backgroundColor: t.solid,
    },
    addBtnText: { fontSize: 15, fontWeight: '600', color: t.onSolid },
    dateNavBar: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'center',
      maxWidth: '100%',
      gap: 4,
      height: 48,
      borderRadius: 24,
      paddingHorizontal: 5,
      marginBottom: 16,
      backgroundColor: t.control,
    },
    dateNavArrow: {
      width: 38,
      height: 38,
      borderRadius: 19,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: t.panel,
    },
    dateNavArrowDisabled: { opacity: 0.4 },
    dateNavCenter: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 1,
      gap: 7,
      height: 42,
      paddingHorizontal: 8,
    },
    dateNavText: { fontSize: 15, fontWeight: '600', color: t.ink },

    // Day list
    transactionsContainer: { marginTop: 2 },
    daySection: { marginBottom: 16 },
    dayHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 4,
      marginBottom: 12,
    },
    dayLabel: { fontSize: 16, fontWeight: '500', color: t.ink },
    daySpentTotal: { fontSize: 13, color: t.muted, fontVariant: ['tabular-nums'] },
    txCardsList: { gap: TRANSACTION_ROW_GAP },

    // Empty and error
    centerContainer: { alignItems: 'center', paddingVertical: 50 },
    errorTitle: { fontSize: 16, fontWeight: '700', color: t.ink, marginTop: 10, marginBottom: 4 },
    errorSubtitle: { fontSize: 14, color: t.muted, marginBottom: 14, textAlign: 'center' },
    retryBtn: {
      height: 46,
      borderRadius: 23,
      paddingHorizontal: 24,
      justifyContent: 'center',
      backgroundColor: t.solid,
    },
    retryBtnText: { color: t.onSolid, fontSize: 15, fontWeight: '700' },
    emptyContainer: {
      alignItems: 'center',
      borderRadius: 28,
      backgroundColor: t.card,
      paddingVertical: 36,
      paddingHorizontal: 26,
    },
    emptyTitle: { fontSize: 17, fontWeight: '700', color: t.ink, marginTop: 12, marginBottom: 4 },
    emptySubtitle: { fontSize: 14, lineHeight: 20, color: t.muted, textAlign: 'center' },
    bottomSpacer: { height: 60 },
  });
};
