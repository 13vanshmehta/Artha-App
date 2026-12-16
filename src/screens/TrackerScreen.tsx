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
import { transactionMetaLine } from '../utils/refunds';
import { Modal } from '../components/common/Modal';
import { AppIcon } from '../components/icons/AppIcon';
import { TrackerSkeleton } from '../components/common/Skeleton';
import { StaggerReveal } from '../components/common/StaggerReveal';
import { getCategoryIconConfig } from '../components/icons/categoryIcons';
import { colors } from '../theme/colors';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { RecentDayGroup, Transaction, TransactionType } from '../api/types';
import { transactionsApi } from '../api/transactions';
import { analyticsApi } from '../api/analytics';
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
  onScrollingChange?: (isScrolling: boolean) => void;
  onOpenAddTransaction?: (type?: TransactionType, date?: Date) => void;
  onEditTransaction?: (item: Transaction) => void;
  onDuplicateTransaction?: (item: Transaction) => void;
  onDeleteTransaction?: (id: string, merchant?: string) => Promise<void> | void;
  onOpenCollaborativeSource?: (item: Transaction) => void;
  /** Jump to this day (e.g. opened from a notification). A new `key` re-applies it. */
  focusRequest?: { date: Date; key: number } | null;
}

export const TrackerScreen: React.FC<TrackerScreenProps> = ({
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

  // Server state: selected day transactions & whole-month totals
  const [dayGroups, setDayGroups] = useState<RecentDayGroup[]>([]);
  const [monthlyTotals, setMonthlyTotals] = useState<{ spent: number; income: number }>({
    spent: 0,
    income: 0,
  });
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

  // Fetch transactions for the selected date (default: Today)
  const fetchRecent = useCallback(
    async (refresh = false) => {
      if (refresh) {
        setIsRefreshing(true);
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
        setIsRefreshing(false);
      }
    },
    [selectedDate],
  );

  useEffect(() => {
    fetchRecent();

    // Subscribe to queryClient cache invalidations on ['transactions']
    const unsubscribe = queryClient.subscribe(['transactions'], () => {
      fetchRecent(true);
    });
    return () => unsubscribe();
  }, [fetchRecent]);

  const handleRefresh = useCallback(() => {
    fetchRecent(true);
  }, [fetchRecent]);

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

  const filteredTotalCount = useMemo(() => {
    return filteredDayGroups.reduce((acc, d) => acc + (d.transactions?.length || 0), 0);
  }, [filteredDayGroups]);

  return (
    <View style={styles.screen}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        onScroll={handleScroll}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            colors={[isDark ? '#FFFFFF' : '#D97706', colors.bluePrimary]}
            tintColor={isDark ? '#FFFFFF' : '#D97706'}
            progressBackgroundColor={isDark ? '#18181B' : '#FFFFFF'}
          />
        }
      >
        {/* ======================================================== */}
        {/* 1. TOP HEADER WITH REAL DYNAMIC CURRENT DATE             */}
        {/* ======================================================== */}
        <View style={styles.header}>
          <View>
            <Text style={styles.headerCaption}>PERSONAL FINANCE</Text>
            <Text style={styles.headerTitle}>PE Tracker</Text>
          </View>

          <TouchableOpacity
            style={styles.datePill}
            activeOpacity={0.75}
            onPress={() => setCalendarVisible(true)}
            accessibilityLabel="Open calendar date picker"
            accessibilityRole="button"
          >
            <AppIcon
              name="Calendar"
              size={14}
              color={isDark ? '#FFFFFF' : colors.bluePrimary}
            />
            <Text style={styles.datePillText}>{selectedDateHeader}</Text>
            <AppIcon
              name="ChevronDown"
              size={14}
              color={isDark ? '#A1A1AA' : colors.textSecondary}
            />
          </TouchableOpacity>
        </View>

        {/* ======================================================== */}
        {/* 2. OVERVIEW FINANCIAL SUMMARY STRIP (WHOLE MONTH)        */}
        {/* ======================================================== */}
        <View style={styles.summaryCard}>
          <View style={styles.summaryColumn}>
            <Text style={styles.summaryLabel}>Total Spending</Text>
            <Text style={[styles.summaryValue, { color: isDark ? '#FFFFFF' : '#0F172A' }]}>
              ₹{monthlyTotals.spent.toLocaleString('en-IN')}
            </Text>
          </View>

          <View style={styles.summaryDivider} />

          <View style={styles.summaryColumn}>
            <Text style={styles.summaryLabel}>Total Income</Text>
            <Text style={[styles.summaryValue, { color: '#16A34A' }]}>
              +₹{monthlyTotals.income.toLocaleString('en-IN')}
            </Text>
          </View>

          <View style={styles.summaryDivider} />

          <View style={styles.summaryColumn}>
            <Text style={styles.summaryLabel}>Transactions</Text>
            <Text style={[styles.summaryValue, { color: colors.bluePrimary }]}>
              {totalTransactionCount}
            </Text>
          </View>
        </View>

        {/* ======================================================== */}
        {/* 3. SEARCH BAR & + EXPENSE BUTTON                         */}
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
            onPress={() => onOpenAddTransaction?.(TransactionType.EXPENSE, selectedDate)}
            accessibilityLabel="Add transaction"
          >
            <AppIcon
              name="Plus"
              size={16}
              color={isDark ? '#E0E7FF' : '#312E81'}
              strokeWidth={2.5}
            />
            <Text style={styles.addBtnText}>Transaction</Text>
          </TouchableOpacity>
        </View>

        {/* ======================================================== */}
        {/* 4. SELECTED DAY TRANSACTIONS LIST (MAX 6)                */}
        {/* ======================================================== */}
        {isLoading ? (
          <TrackerSkeleton />
        ) : error ? (
          <View style={styles.centerContainer}>
            <AppIcon name="CircleAlert" size={36} color="#EF4444" />
            <Text style={styles.errorTitle}>Unable to load transactions</Text>
            <Text style={styles.errorSubtitle}>{error}</Text>
            <TouchableOpacity style={styles.retryBtn} onPress={() => fetchRecent(false)}>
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
              const previewTransactions = group.transactions.slice(0, 5);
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

                {/* Day's Transactions Card (capped at 5) */}
                <View style={styles.dayCard}>
                  {previewTransactions.map((tx, idx) => {
                    const catConfig = getCategoryIconConfig(tx.category, isDark);
                    const isIncome =
                      tx.type === TransactionType.INCOME || tx.type === TransactionType.REFUND;
                    const isTransfer = tx.type === TransactionType.TRANSFER;

                    return (
                      <TouchableOpacity
                        key={tx.id}
                        style={[
                          styles.transactionRow,
                          idx === previewTransactions.length - 1 && { borderBottomWidth: 0 },
                        ]}
                        activeOpacity={0.85}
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
                            {isIncome
                              ? `+₹${tx.amount.toLocaleString('en-IN')}`
                              : isTransfer
                              ? `₹${tx.amount.toLocaleString('en-IN')}`
                              : `-₹${tx.amount.toLocaleString('en-IN')}`}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </StaggerReveal>
              );
            })}

            {/* View All Transactions Link (shown only when > 5 transactions) */}
            {filteredTotalCount > 5 && (
              <TouchableOpacity
                style={styles.viewAllRow}
                activeOpacity={0.75}
                onPress={() => setHistoryModalVisible(true)}
              >
                <Text style={styles.viewAllText}>
                  {`View All Transactions (${filteredTotalCount})`}
                </Text>
                <AppIcon name="ArrowRight" size={16} color={colors.bluePrimary} />
              </TouchableOpacity>
            )}
          </View>
        )}

        <View style={styles.bottomSpacer} />
      </ScrollView>

      {/* Header Calendar Date Picker Modal */}
      <CalendarPickerModal
        visible={calendarVisible}
        selectedDate={selectedDate}
        minDate={minJoinDate}
        maxDate={todayDate}
        onSelectDate={(date) => setSelectedDate(startOfLocalDay(date))}
        onClose={() => setCalendarVisible(false)}
      />

      {/* Long-Press Transaction Action Menu */}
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

      {/* Dedicated All Expenses Full Modal */}
      <Modal
        visible={historyModalVisible}
        animationType="slide"
        onRequestClose={() => setHistoryModalVisible(false)}
      >
        <HistoryScreen
          selectedDate={selectedDate}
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
      </Modal>
    </View>
  );
};

const createStyles = (themeColors: typeof colors, isDark: boolean) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: isDark ? '#000000' : '#F2F3F7',
    },
    scrollContent: {
      paddingHorizontal: 20,
      paddingTop: 12,
      paddingBottom: 40,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 16,
    },
    headerCaption: {
      fontSize: 11,
      fontWeight: '700',
      color: isDark ? '#A1A1AA' : colors.textSecondary,
      letterSpacing: 1.1,
      marginBottom: 3,
    },
    headerTitle: {
      fontSize: 28,
      fontWeight: '900',
      color: isDark ? '#FFFFFF' : '#0F172A',
      letterSpacing: -0.6,
    },
    datePill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: isDark ? '#1C1C1E' : '#FFFFFF',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : '#E2E8F0',
      borderRadius: 16,
      paddingHorizontal: 12,
      paddingVertical: 7,
    },
    datePillText: {
      fontSize: 12,
      fontWeight: '700',
      color: isDark ? '#FFFFFF' : colors.textSecondary,
    },
    summaryCard: {
      flexDirection: 'row',
      backgroundColor: isDark ? '#1C1C1E' : '#FFFFFF',
      borderRadius: 20,
      padding: 16,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#E2E8F0',
      marginBottom: 16,
    },
    summaryColumn: {
      flex: 1,
      alignItems: 'center',
    },
    summaryLabel: {
      fontSize: 11,
      fontWeight: '600',
      color: isDark ? '#A1A1AA' : '#64748B',
      marginBottom: 4,
    },
    summaryValue: {
      fontSize: 14.5,
      fontWeight: '800',
    },
    summaryDivider: {
      width: 1,
      backgroundColor: isDark ? 'rgba(255, 255, 255, 0.1)' : '#F1F5F9',
      marginVertical: 4,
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
      backgroundColor: isDark ? '#000000' : 'rgba(241, 245, 249, 0.95)',
      borderRadius: 999,
      paddingHorizontal: 18,
      height: 48,
      borderWidth: 1,
      borderColor: isDark
        ? 'rgba(255, 255, 255, 0.2)'
        : 'rgba(255, 255, 255, 0.95)',
      shadowColor: isDark ? '#000000' : '#64748B',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: isDark ? 0 : 0.14,
      shadowRadius: 10,
      elevation: isDark ? 0 : 3,
      gap: 10,
    },
    searchInput: {
      flex: 1,
      fontSize: 13.5,
      color: isDark ? '#FFFFFF' : '#0F172A',
      padding: 0,
    },
    addBtn: {
      height: 48,
      paddingHorizontal: 16,
      borderRadius: 999,
      backgroundColor: isDark ? '#000000' : '#EDEFFD',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(165, 180, 252, 0.35)' : '#D7DCFA',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      shadowColor: isDark ? '#000000' : '#4F46E5',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: isDark ? 0 : 0.12,
      shadowRadius: 10,
      elevation: isDark ? 0 : 2,
    },
    addBtnText: {
      fontSize: 13.5,
      fontWeight: '700',
      color: isDark ? '#E0E7FF' : '#312E81',
    },
    transactionsContainer: {
      marginTop: 4,
    },
    daySection: {
      marginBottom: 18,
    },
    dayHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 8,
      paddingHorizontal: 2,
    },
    dayLabel: {
      fontSize: 13,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    daySpentTotal: {
      fontSize: 12,
      fontWeight: '600',
      color: isDark ? '#A1A1AA' : '#64748B',
    },
    dayCard: {
      backgroundColor: isDark ? '#1C1C1E' : '#FFFFFF',
      borderRadius: 20,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#E2E8F0',
      overflow: 'hidden',
    },
    transactionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      padding: 14,
      borderBottomWidth: 1,
      borderBottomColor: isDark ? 'rgba(255, 255, 255, 0.06)' : '#F1F5F9',
    },
    catIconCircle: {
      width: 40,
      height: 40,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 12,
    },
    txMain: {
      flex: 1,
      minWidth: 0,
      justifyContent: 'center',
    },
    txMerchant: {
      fontSize: 14,
      fontWeight: '700',
      color: isDark ? '#FFFFFF' : '#0F172A',
      marginBottom: 2,
    },
    txMeta: {
      fontSize: 11.5,
      color: isDark ? '#A1A1AA' : '#64748B',
    },
    txRight: {
      alignItems: 'flex-end',
      marginLeft: 8,
      flexShrink: 0,
    },
    txAmount: {
      fontSize: 14.5,
      fontWeight: '800',
      marginBottom: 4,
    },
    txAmountExpense: {
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    txAmountIncome: {
      color: '#16A34A',
    },
    txAmountTransfer: {
      color: colors.bluePrimary,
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
      paddingVertical: 14,
      borderRadius: 14,
      backgroundColor: isDark ? '#1C1C1E' : '#FFFFFF',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#E2E8F0',
      marginTop: 8,
    },
    viewAllText: {
      fontSize: 13.5,
      fontWeight: '700',
      color: colors.bluePrimary,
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
      color: isDark ? '#FFFFFF' : '#0F172A',
      marginTop: 10,
      marginBottom: 4,
    },
    errorSubtitle: {
      fontSize: 12,
      color: isDark ? '#A1A1AA' : '#64748B',
      marginBottom: 12,
    },
    retryBtn: {
      backgroundColor: colors.bluePrimary,
      paddingHorizontal: 16,
      paddingVertical: 8,
      borderRadius: 10,
    },
    retryBtnText: {
      color: '#FFFFFF',
      fontSize: 12.5,
      fontWeight: '700',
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
      color: isDark ? '#FFFFFF' : '#0F172A',
      marginTop: 12,
      marginBottom: 4,
    },
    emptySubtitle: {
      fontSize: 12.5,
      color: isDark ? '#A1A1AA' : '#64748B',
      textAlign: 'center',
      lineHeight: 18,
    },
    bottomSpacer: {
      height: 60,
    },
  });
