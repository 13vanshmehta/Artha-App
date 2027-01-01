import React, { useState, useMemo, useCallback, useRef, useEffect, useContext } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  FlatList,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  Platform,
  StatusBar,
} from 'react-native';
import { transactionTypeLabel } from '../utils/transactionLabels';
import { describeApiError } from '../utils/apiErrors';
import { transactionMetaLine, transactionQuietBadges } from '../utils/refunds';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { AppIcon } from '../components/icons/AppIcon';
import { HistorySkeleton, LoadMoreSkeleton } from '../components/common/Skeleton';
import { StaggerReveal } from '../components/common/StaggerReveal';
import { useSkeletonTransition } from '../hooks/useSkeletonTransition';
import { getCategoryIconConfig } from '../components/icons/categoryIcons';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { colors } from '../theme/colors';
import { toast } from '../context/ToastContext';
import { alert } from '../context/AlertContext';
import {
  Account,
  AccountType,
  Transaction,
  TransactionFilters,
  TransactionSourceType,
  TransactionType,
} from '../api/types';
import { transactionsApi } from '../api/transactions';
import { accountsApi } from '../api/accounts';
import { queryClient } from '../state/queryClient';
import {
  formatCurrentHeaderDate,
  isSameLocalDay,
  startOfLocalDay,
  toLocalDateKey,
} from '../utils/date';
import { CalendarPickerModal, CalendarRangeMode } from '../components/common/CalendarPickerModal';
import { TransactionActionMenuModal } from '../components/finance/TransactionActionMenuModal';

interface HistoryScreenProps {
  selectedDate?: Date;
  embeddedInSheet?: boolean;
  initialShowAllDates?: boolean;
  onDateChange?: (date: Date) => void;
  onClose?: () => void;
  onEditTransaction?: (transaction: Transaction) => void;
  onDuplicateTransaction?: (transaction: Transaction) => void;
  onDeleteTransaction?: (id: string, merchant?: string) => Promise<void> | void;
  onOpenCollaborativeSource?: (transaction: Transaction) => void;
}

type RangeMode = CalendarRangeMode;

export const HistoryScreen: React.FC<HistoryScreenProps> = ({
  selectedDate,
  embeddedInSheet = false,
  initialShowAllDates = true,
  onDateChange,
  onClose,
  onEditTransaction,
  onDuplicateTransaction,
  onDeleteTransaction,
  onOpenCollaborativeSource,
}) => {
  const { isDark, colors: themeColors } = useTheme();
  const { user } = useAuth();
  const styles = useMemo(() => createStyles(themeColors, isDark), [themeColors, isDark]);
  const insets = useContext(SafeAreaInsetsContext);
  const topPadding = Math.max(insets?.top ?? 0, Platform.OS === 'ios' ? 44 : 24);
  const bottomMargin = Math.max(insets?.bottom ?? 0, 12) + 8;

  const todayDate = useMemo(() => startOfLocalDay(), []);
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

  const [activeDate, setActiveDate] = useState<Date>(() =>
    startOfLocalDay(selectedDate ?? new Date()),
  );
  const [calendarVisible, setCalendarVisible] = useState(false);
  const [actionMenuTx, setActionMenuTx] = useState<Transaction | null>(null);

  useEffect(() => {
    if (selectedDate) {
      setActiveDate(startOfLocalDay(selectedDate));
    }
  }, [selectedDate]);

  const updateActiveDate = useCallback(
    (nextDate: Date) => {
      const normalized = startOfLocalDay(nextDate);
      const clampedTime = Math.min(
        Math.max(normalized.getTime(), minJoinDate.getTime()),
        todayDate.getTime(),
      );
      const clamped = new Date(clampedTime);
      setActiveDate(clamped);
      onDateChange?.(clamped);
    },
    [onDateChange, minJoinDate, todayDate],
  );

  // Filter State
  const [rangeMode, setRangeMode] = useState<RangeMode>(() =>
    initialShowAllDates ? 'all' : 'day',
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedType, setSelectedType] = useState<TransactionType | undefined>(undefined);
  const [selectedSourceType, setSelectedSourceType] = useState<TransactionSourceType | undefined>(undefined);
  const [selectedAccountType, setSelectedAccountType] = useState<AccountType | undefined>(undefined);
  const [selectedAccountId, setSelectedAccountId] = useState<string | undefined>(undefined);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<string | undefined>(undefined);
  const [selectedSort, setSelectedSort] = useState<'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc'>('date_desc');
  const [showFilterDrawer, setShowFilterDrawer] = useState(false);
  const filterTransition = useSkeletonTransition(170);

  useEffect(() => {
    setRangeMode(initialShowAllDates ? 'all' : 'day');
  }, [initialShowAllDates]);

  const dateHeaderLabel = useMemo(
    () => formatCurrentHeaderDate(activeDate),
    [activeDate],
  );

  const rangeInfo = useMemo(() => {
    if (rangeMode === 'all') {
      return {
        startDateKey: undefined as string | undefined,
        endDateKey: undefined as string | undefined,
        headerCaption: 'ALL DATES',
        navLabel: 'All Dates',
        searchPlaceholder: 'Search all transactions...',
        canGoPrev: false,
        canGoNext: false,
      };
    }

    if (rangeMode === 'week') {
      const dayOfWeek = (activeDate.getDay() + 6) % 7; // Monday = 0
      const rawStart = new Date(
        activeDate.getFullYear(),
        activeDate.getMonth(),
        activeDate.getDate() - dayOfWeek,
      );
      const rawEnd = new Date(
        rawStart.getFullYear(),
        rawStart.getMonth(),
        rawStart.getDate() + 6,
      );
      const clampedStart =
        rawStart.getTime() < minJoinDate.getTime() ? minJoinDate : rawStart;
      const clampedEnd =
        rawEnd.getTime() > todayDate.getTime() ? todayDate : rawEnd;

      const sameMonth =
        rawStart.getMonth() === rawEnd.getMonth() &&
        rawStart.getFullYear() === rawEnd.getFullYear();
      const shortRange = sameMonth
        ? `${rawStart.getDate()} – ${rawEnd.getDate()} ${rawEnd.toLocaleDateString('en-IN', { month: 'short' })}`
        : `${rawStart.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} – ${rawEnd.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`;
      const fullRange = sameMonth
        ? `${rawStart.getDate()} – ${rawEnd.getDate()} ${rawEnd.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}`
        : `${rawStart.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} – ${rawEnd.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`;
      const isCurrentWeek =
        todayDate.getTime() >= rawStart.getTime() &&
        todayDate.getTime() <= rawEnd.getTime();

      return {
        startDateKey: toLocalDateKey(clampedStart),
        endDateKey: toLocalDateKey(clampedEnd),
        headerCaption: fullRange.toUpperCase(),
        navLabel: isCurrentWeek ? `This Week · ${shortRange}` : fullRange,
        searchPlaceholder: `Search ${shortRange}...`,
        canGoPrev: rawStart.getTime() > minJoinDate.getTime(),
        canGoNext: rawEnd.getTime() < todayDate.getTime(),
      };
    }

    if (rangeMode === 'month') {
      const rawStart = new Date(activeDate.getFullYear(), activeDate.getMonth(), 1);
      const rawEnd = new Date(activeDate.getFullYear(), activeDate.getMonth() + 1, 0);
      const clampedStart =
        rawStart.getTime() < minJoinDate.getTime() ? minJoinDate : rawStart;
      const clampedEnd =
        rawEnd.getTime() > todayDate.getTime() ? todayDate : rawEnd;

      const fullMonth = activeDate.toLocaleDateString('en-IN', {
        month: 'long',
        year: 'numeric',
      });
      const shortMonth = activeDate.toLocaleDateString('en-IN', {
        month: 'short',
        year: 'numeric',
      });
      const isCurrentMonth =
        activeDate.getFullYear() === todayDate.getFullYear() &&
        activeDate.getMonth() === todayDate.getMonth();

      return {
        startDateKey: toLocalDateKey(clampedStart),
        endDateKey: toLocalDateKey(clampedEnd),
        headerCaption: fullMonth.toUpperCase(),
        navLabel: isCurrentMonth ? `This Month · ${shortMonth}` : fullMonth,
        searchPlaceholder: `Search ${fullMonth}...`,
        canGoPrev: rawStart.getTime() > minJoinDate.getTime(),
        canGoNext: rawEnd.getTime() < todayDate.getTime(),
      };
    }

    // rangeMode === 'day'
    const dayKey = toLocalDateKey(activeDate);
    return {
      startDateKey: dayKey,
      endDateKey: dayKey,
      headerCaption: dateHeaderLabel.toUpperCase(),
      navLabel: isSameLocalDay(activeDate, todayDate)
        ? `Today · ${dateHeaderLabel}`
        : dateHeaderLabel,
      searchPlaceholder: `Search ${dateHeaderLabel}...`,
      canGoPrev: activeDate.getTime() > minJoinDate.getTime(),
      canGoNext: activeDate.getTime() < todayDate.getTime(),
    };
  }, [rangeMode, activeDate, minJoinDate, todayDate, dateHeaderLabel]);

  const handlePrevPeriod = () => {
    if (!rangeInfo.canGoPrev) return;
    if (rangeMode === 'week') {
      updateActiveDate(
        new Date(activeDate.getFullYear(), activeDate.getMonth(), activeDate.getDate() - 7),
      );
      return;
    }
    if (rangeMode === 'month') {
      updateActiveDate(new Date(activeDate.getFullYear(), activeDate.getMonth() - 1, 1));
      return;
    }
    updateActiveDate(
      new Date(activeDate.getFullYear(), activeDate.getMonth(), activeDate.getDate() - 1),
    );
  };

  const handleNextPeriod = () => {
    if (!rangeInfo.canGoNext) return;
    if (rangeMode === 'week') {
      updateActiveDate(
        new Date(activeDate.getFullYear(), activeDate.getMonth(), activeDate.getDate() + 7),
      );
      return;
    }
    if (rangeMode === 'month') {
      updateActiveDate(new Date(activeDate.getFullYear(), activeDate.getMonth() + 1, 1));
      return;
    }
    updateActiveDate(
      new Date(activeDate.getFullYear(), activeDate.getMonth(), activeDate.getDate() + 1),
    );
  };

  // Accounts list for filters — hydrate synchronously from cache for instant open
  const [accounts, setAccounts] = useState<Account[]>(() => {
    const cached = queryClient.getEntry<Account[]>(['accounts']);
    return Array.isArray(cached?.data) ? cached.data : [];
  });

  // Transactions State (Cursor Pagination)
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [isLoadingInitial, setIsLoadingInitial] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [txError, setTxError] = useState<string | null>(null);

  // Search Debouncing
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleSearchChange = (text: string) => {
    setSearchQuery(text);
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(() => {
      setDebouncedSearch(text.trim());
    }, 350);
  };

  // Fetch Accounts for filter options (cached)
  useEffect(() => {
    let active = true;
    queryClient
      .fetchQuery<Account[]>(['accounts'], () => accountsApi.getAccounts(), {
        staleTime: 60_000,
      })
      .then((next) => {
        if (active && Array.isArray(next)) setAccounts(next);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Fetch Transactions List (Initial or Filter Change)
  const fetchTransactionsList = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) {
        setIsRefreshing(true);
      } else {
        setIsLoadingInitial(true);
      }
      setTxError(null);

      try {
        const filters: TransactionFilters = {
          limit: 50,
          startDate: rangeInfo.startDateKey,
          endDate: rangeInfo.endDateKey,
          search: debouncedSearch || undefined,
          type: selectedType,
          sourceType: selectedSourceType,
          accountId: selectedAccountId,
          paymentMethod: selectedPaymentMethod,
          sort: selectedSort,
        };

        const res = await transactionsApi.getTransactions(filters);
        setTransactions(res.items || []);
        setNextCursor(res.nextCursor || null);
        setHasMore(Boolean(res.hasMore));
      } catch (err: any) {
        setTxError(err.message || 'Unable to load transactions.');
      } finally {
        setIsLoadingInitial(false);
        setIsRefreshing(false);
      }
    },
    [rangeInfo.startDateKey, rangeInfo.endDateKey, debouncedSearch, selectedType, selectedSourceType, selectedAccountId, selectedPaymentMethod, selectedSort],
  );

  // Reset & re-fetch when filters change
  useEffect(() => {
    fetchTransactionsList();
  }, [fetchTransactionsList]);

  // Refresh in place when a transaction is added, edited or deleted elsewhere.
  useEffect(() => {
    return queryClient.subscribe(['transactions'], () => {
      fetchTransactionsList(true);
    });
  }, [fetchTransactionsList]);

  // Load Next Page (Cursor Pagination)
  const handleLoadMore = async () => {
    if (!hasMore || !nextCursor || isLoadingMore || isLoadingInitial) return;

    setIsLoadingMore(true);
    try {
      const filters: TransactionFilters = {
        limit: 50,
        cursor: nextCursor,
        startDate: rangeInfo.startDateKey,
        endDate: rangeInfo.endDateKey,
        search: debouncedSearch || undefined,
        type: selectedType,
        sourceType: selectedSourceType,
        accountId: selectedAccountId,
        paymentMethod: selectedPaymentMethod,
        sort: selectedSort,
      };

      const res = await transactionsApi.getTransactions(filters);
      setTransactions((prev) => {
        // Prevent duplicate items
        const existingIds = new Set(prev.map((t) => t.id));
        const newItems = (res.items || []).filter((t) => !existingIds.has(t.id));
        return [...prev, ...newItems];
      });
      setNextCursor(res.nextCursor || null);
      setHasMore(Boolean(res.hasMore));
    } catch {
      // Keep existing items intact
    } finally {
      setIsLoadingMore(false);
    }
  };

  // Delete transaction (after confirmation)
  const handleDelete = async (tx: Transaction) => {
    const confirmed = await alert.confirm({
      title: 'Delete Transaction',
      message: `Delete ${tx.merchant || tx.category} (₹${tx.amount.toLocaleString('en-IN')})? This will update account balances.`,
      confirmText: 'Delete',
      cancelText: 'Cancel',
      isDestructive: true,
      icon: 'Trash2',
    });
    if (!confirmed) return;

    try {
      if (onDeleteTransaction) {
        await onDeleteTransaction(tx.id, tx.merchant || undefined);
      } else {
        await transactionsApi.deleteTransaction(tx.id);
        queryClient.invalidateQueries(['transactions']);
        queryClient.invalidateQueries(['home']);
      }

      // Optimistically remove from list
      setTransactions((prev) => prev.filter((t) => t.id !== tx.id));

      // App's delete handler already shows its own toast.
      if (!onDeleteTransaction) {
        toast.success(`Deleted ${tx.merchant || tx.category || 'transaction'}.`, 'Transaction Deleted');
      }
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'delete the transaction');
      toast.error(message, title);
    }
  };

  // Active filters list for removable chips
  const activeFilterChips = useMemo(() => {
    const chips: Array<{ id: string; label: string; onRemove: () => void }> = [];
    if (debouncedSearch) {
      chips.push({
        id: 'search',
        label: `"${debouncedSearch}"`,
        onRemove: () => {
          setSearchQuery('');
          setDebouncedSearch('');
        },
      });
    }
    if (selectedType) {
      chips.push({
        id: 'type',
        label: `Type: ${selectedType}`,
        onRemove: () => setSelectedType(undefined),
      });
    }
    if (selectedAccountId) {
      const acc = accounts.find((a) => a.id === selectedAccountId);
      chips.push({
        id: 'account',
        label: `Account: ${acc?.name || 'Selected'}`,
        onRemove: () => setSelectedAccountId(undefined),
      });
    }
    if (selectedPaymentMethod) {
      chips.push({
        id: 'paymentMethod',
        label: `Method: ${selectedPaymentMethod}`,
        onRemove: () => setSelectedPaymentMethod(undefined),
      });
    }
    if (selectedSort !== 'date_desc') {
      chips.push({
        id: 'sort',
        label: selectedSort === 'amount_desc' ? 'Amount: High to Low' : selectedSort === 'amount_asc' ? 'Amount: Low to High' : 'Oldest First',
        onRemove: () => setSelectedSort('date_desc'),
      });
    }
    return chips;
  }, [debouncedSearch, selectedType, selectedAccountId, selectedPaymentMethod, selectedSort, accounts]);

  const accountTypeMap = useMemo(() => {
    const map = new Map<string, AccountType>();
    for (const a of accounts) {
      map.set(a.id, a.type);
    }
    return map;
  }, [accounts]);

  const visibleTransactions = useMemo(() => {
    if (!selectedAccountType) return transactions;
    return transactions.filter((tx) => {
      const accType = tx.accountId ? accountTypeMap.get(tx.accountId) : undefined;
      if (accType) return accType === selectedAccountType;
      if (selectedAccountType === AccountType.CASH) return tx.paymentMethod === 'CASH';
      if (selectedAccountType === AccountType.WALLET) return tx.paymentMethod === 'WALLET' || tx.paymentMethod === 'UPI';
      if (selectedAccountType === AccountType.BANK) {
        return tx.paymentMethod === 'BANK_TRANSFER' || tx.paymentMethod === 'DEBIT_CARD' || tx.paymentMethod === 'CREDIT_CARD';
      }
      return false;
    });
  }, [transactions, selectedAccountType, accountTypeMap]);

  return (
    <View style={styles.container}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
      {/* 1. Header Bar — matches AccountPageSheetModal when embedded in a sheet */}
      <View
        style={[
          styles.header,
          embeddedInSheet
            ? styles.sheetHeader
            : { paddingTop: topPadding + 6 },
        ]}
      >
        {embeddedInSheet ? (
          <>
            <Text style={styles.sheetTopLabel} numberOfLines={1}>
              {rangeInfo.headerCaption}
            </Text>
            <Text style={styles.sheetTitle} numberOfLines={1}>
              All Transactions
            </Text>
          </>
        ) : (
          <View style={styles.topNavRow}>
            <View style={styles.headerLeft}>
              <View style={styles.headerTitleBlock}>
                <Text style={styles.headerCaption}>
                  {rangeInfo.headerCaption}
                </Text>
                <Text style={styles.headerTitle} numberOfLines={1}>
                  All Transactions
                </Text>
              </View>
            </View>
          </View>
        )}
      </View>

      {/* ======================================================== */}
      {/* TRANSACTIONS FOR SELECTED DATE                           */}
      {/* ======================================================== */}
      <View style={{ flex: 1 }}>
          {/* Search + Filter Row */}
          <View style={styles.searchRow}>
            <View style={styles.searchBar}>
              <TextInput
                style={styles.searchInput}
                placeholder={rangeInfo.searchPlaceholder}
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
              style={[
                styles.filterToggleBtn,
                (showFilterDrawer || activeFilterChips.length > 0) && styles.filterToggleBtnActive,
              ]}
              onPress={() => setShowFilterDrawer((prev) => !prev)}
              delayPressIn={0}
            >
              <AppIcon
                name="SlidersHorizontal"
                size={18}
                color={
                  showFilterDrawer || activeFilterChips.length > 0
                    ? isDark
                      ? '#000000'
                      : '#FFFFFF'
                    : isDark
                      ? '#FFFFFF'
                      : '#0F172A'
                }
              />
            </TouchableOpacity>
          </View>

          {/* Quick Account Type Filter Pills (Centered: All · Cash · Bank · Wallet) */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ flexGrow: 0, flexShrink: 0 }}
            contentContainerStyle={styles.accountPillsContent}
          >
            {(
              [
                { key: undefined, label: 'All' },
                { key: AccountType.CASH, label: 'Cash' },
                { key: AccountType.BANK, label: 'Bank' },
                { key: AccountType.WALLET, label: 'Wallet' },
              ] as Array<{ key: AccountType | undefined; label: string }>
            ).map((opt) => {
              const active = selectedAccountType === opt.key && !selectedAccountId;
              return (
                <TouchableOpacity
                  key={opt.label}
                  onPress={() => {
                    if (selectedAccountType === opt.key && !selectedAccountId) return;
                    filterTransition.trigger(() => {
                      setSelectedAccountType(opt.key);
                      setSelectedAccountId(undefined);
                    });
                  }}
                  activeOpacity={0.82}
                  delayPressIn={0}
                  style={[
                    styles.accountPill,
                    active && styles.accountPillActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.accountPillText,
                      active && styles.accountPillTextActive,
                    ]}
                  >
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {/* Filter Drawer if open */}
          {showFilterDrawer && (
            <View style={styles.filterDrawer}>
              <Text style={styles.drawerSectionTitle}>Transaction Type</Text>
              <View style={styles.drawerChipsRow}>
                {[undefined, TransactionType.EXPENSE, TransactionType.INCOME, TransactionType.REFUND, TransactionType.CASHBACK, TransactionType.REIMBURSEMENT, TransactionType.TRANSFER].map((t) => (
                  <TouchableOpacity
                    key={t || 'ALL'}
                    style={[styles.drawerChip, selectedType === t && styles.drawerChipActive]}
                    onPress={() => setSelectedType(t)}
                    delayPressIn={0}
                  >
                    <Text style={[styles.drawerChipText, selectedType === t && styles.drawerChipTextActive]}>
                      {t ? transactionTypeLabel(t) : 'All Types'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.drawerSectionTitle}>Source</Text>
              <View style={styles.drawerChipsRow}>
                {(
                  [
                    [undefined, 'All Sources'],
                    ['PERSONAL', 'Personal'],
                    ['GROUP_EXPENSE', 'Group Expenses'],
                    ['DIRECT_EXPENSE', 'Direct Shared'],
                    ['SETTLEMENT', 'Settlements'],
                    ['REIMBURSEMENT', 'Reimbursements'],
                  ] as Array<[TransactionSourceType | undefined, string]>
                ).map(([src, label]) => (
                  <TouchableOpacity
                    key={src || 'ALL_SRC'}
                    style={[styles.drawerChip, selectedSourceType === src && styles.drawerChipActive]}
                    onPress={() => setSelectedSourceType(src)}
                    delayPressIn={0}
                  >
                    <Text
                      style={[
                        styles.drawerChipText,
                        selectedSourceType === src && styles.drawerChipTextActive,
                      ]}
                    >
                      {label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.drawerSectionTitle}>Sort Order</Text>
              <View style={styles.drawerChipsRow}>
                {[
                  { key: 'date_desc', label: 'Newest First' },
                  { key: 'date_asc', label: 'Oldest First' },
                  { key: 'amount_desc', label: 'Amount: High to Low' },
                  { key: 'amount_asc', label: 'Amount: Low to High' },
                ].map((s) => (
                  <TouchableOpacity
                    key={s.key}
                    style={[styles.drawerChip, selectedSort === s.key && styles.drawerChipActive]}
                    onPress={() => setSelectedSort(s.key as any)}
                    delayPressIn={0}
                  >
                    <Text style={[styles.drawerChipText, selectedSort === s.key && styles.drawerChipTextActive]}>
                      {s.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}

          {/* Removable Active Filter Chips (Non-conflicting wrap) */}
          {activeFilterChips.length > 0 && (
            <View style={styles.activeChipsWrap}>
              {activeFilterChips.map((chip) => (
                <View key={chip.id} style={styles.removableChip}>
                  <Text style={styles.removableChipText}>{chip.label}</Text>
                  <TouchableOpacity onPress={chip.onRemove} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }} delayPressIn={0}>
                    <AppIcon name="X" size={12} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
              ))}
              <TouchableOpacity
                onPress={() =>
                  filterTransition.trigger(() => {
                    setSearchQuery('');
                    setDebouncedSearch('');
                    setSelectedType(undefined);
                    setSelectedAccountType(undefined);
                    setSelectedAccountId(undefined);
                    setSelectedPaymentMethod(undefined);
                    setSelectedSort('date_desc');
                  })
                }
                delayPressIn={0}
              >
                <Text style={styles.clearAllText}>Clear All</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Transactions List */}
          {isLoadingInitial || filterTransition.transitioning ? (
            <HistorySkeleton />
          ) : txError ? (
            <View style={styles.centerContainer}>
              <AppIcon name="CircleAlert" size={36} color="#EF4444" />
              <Text style={styles.errorTitle}>Unable to load transactions</Text>
              <Text style={styles.errorSubtitle}>{txError}</Text>
              <TouchableOpacity style={styles.retryBtn} onPress={() => fetchTransactionsList()} delayPressIn={0}>
                <Text style={styles.retryBtnText}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : visibleTransactions.length === 0 ? (
            <View style={styles.centerContainer}>
              <AppIcon name="ReceiptText" size={42} color={isDark ? '#3F3F46' : '#CBD5E1'} />
              <Text style={styles.emptyTitle}>No transactions found</Text>
              <Text style={styles.emptySubtitle}>
                {debouncedSearch || selectedType || selectedAccountType || selectedAccountId
                  ? 'No records match your active search or filters.'
                  : 'Your financial journey starts here. Add your first transaction to begin tracking.'}
              </Text>
            </View>
          ) : (
            <FlatList
              data={visibleTransactions}
              keyExtractor={(tx) => tx.id}
              style={{ flex: 1 }}
              contentContainerStyle={styles.listContent}
              keyboardShouldPersistTaps="handled"
              initialNumToRender={12}
              maxToRenderPerBatch={10}
              windowSize={5}
              removeClippedSubviews={Platform.OS === 'android'}
              refreshControl={
                <RefreshControl
                  refreshing={isRefreshing}
                  onRefresh={() => fetchTransactionsList(true)}
                  colors={[isDark ? '#F58A07' : colors.navyPrimary, colors.bluePrimary]}
                  tintColor={isDark ? '#F58A07' : colors.navyPrimary}
                  progressBackgroundColor={isDark ? '#000000' : '#FFFFFF'}
                />
              }
              renderItem={({ item: tx, index: txIdx }) => {
                const iconCfg = getCategoryIconConfig(tx.category, isDark);
                const isIncome = tx.type === TransactionType.INCOME || tx.type === TransactionType.REFUND || tx.type === TransactionType.REIMBURSEMENT || tx.type === TransactionType.CASHBACK;
                const isTransfer = tx.type === TransactionType.TRANSFER;

                return (
                  <StaggerReveal index={txIdx}>
                    <TouchableOpacity
                      style={styles.txCard}
                      activeOpacity={0.85}
                      delayPressIn={0}
                      onLongPress={() => setActionMenuTx(tx)}
                      delayLongPress={320}
                    >
                      <View style={[styles.catIconCircle, { backgroundColor: iconCfg.backgroundColor }]}>
                        <AppIcon name={iconCfg.iconName} size={18} color={iconCfg.iconColor} />
                      </View>

                      <View style={styles.txInfo}>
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
                        {(() => {
                          const badges = transactionQuietBadges(tx);
                          if (badges.length === 0) return null;
                          return (
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 4 }}>
                              {badges.map((badge) => (
                                <View
                                  key={badge}
                                  style={{
                                    paddingHorizontal: 7,
                                    paddingVertical: 2,
                                    borderRadius: 999,
                                    backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#EEF2F7',
                                    borderWidth: StyleSheet.hairlineWidth,
                                    borderColor: isDark ? 'rgba(255,255,255,0.20)' : '#CBD5E1',
                                  }}
                                >
                                  <Text
                                    style={{
                                      fontSize: 11,
                                      fontWeight: '600',
                                      color: isDark ? 'rgba(255,255,255,0.78)' : '#475569',
                                    }}
                                    numberOfLines={1}
                                  >
                                    {badge}
                                  </Text>
                                </View>
                              ))}
                            </View>
                          );
                        })()}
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
                  </StaggerReveal>
                );
              }}
              ListFooterComponent={
                <View>
                  {hasMore ? (
                    isLoadingMore ? (
                      <LoadMoreSkeleton count={2} />
                    ) : (
                      <TouchableOpacity
                        style={styles.loadMoreBtn}
                        delayPressIn={0}
                        onPress={handleLoadMore}
                        disabled={isLoadingMore}
                      >
                        <Text style={styles.loadMoreBtnText}>Load More Transactions</Text>
                      </TouchableOpacity>
                    )
                  ) : null}
                  <View style={{ height: 100 }} />
                </View>
              }
            />
          )}
      </View>

      {/* Floating Bottom Date / Week / Month Navbar Capsule (defaults to All Dates) */}
      <View style={[styles.bottomNavWrapper, { bottom: bottomMargin }]}>
        <View style={styles.bottomNavCapsule}>
          <TouchableOpacity
            style={[styles.bottomNavArrow, !rangeInfo.canGoPrev && styles.bottomNavArrowDisabled]}
            onPress={handlePrevPeriod}
            disabled={!rangeInfo.canGoPrev}
            activeOpacity={0.7}
            delayPressIn={0}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityLabel={rangeMode === 'all' ? 'Previous period unavailable in all dates' : `Previous ${rangeMode}`}
          >
            <AppIcon
              name="ChevronLeft"
              size={18}
              color={
                rangeInfo.canGoPrev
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
            style={styles.bottomNavDateBtn}
            onPress={() => setCalendarVisible(true)}
            activeOpacity={0.75}
            delayPressIn={0}
            accessibilityLabel="Choose date, week, month, or all dates"
          >
            <AppIcon
              name="Calendar"
              size={15}
              color={isDark ? '#F58A07' : colors.navyPrimary}
            />
            <Text style={styles.bottomNavDateText} numberOfLines={1}>
              {rangeInfo.navLabel}
            </Text>
            <AppIcon
              name="ChevronUp"
              size={14}
              color={isDark ? '#A1A1AA' : colors.textSecondary}
            />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.bottomNavArrow, !rangeInfo.canGoNext && styles.bottomNavArrowDisabled]}
            onPress={handleNextPeriod}
            disabled={!rangeInfo.canGoNext}
            activeOpacity={0.7}
            delayPressIn={0}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityLabel={rangeMode === 'all' ? 'Next period unavailable in all dates' : `Next ${rangeMode}`}
          >
            <AppIcon
              name="ChevronRight"
              size={18}
              color={
                rangeInfo.canGoNext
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
      </View>

      <CalendarPickerModal
        visible={calendarVisible}
        selectedDate={activeDate}
        minDate={minJoinDate}
        maxDate={todayDate}
        rangeMode={rangeMode}
        onRangeModeChange={setRangeMode}
        onSelectDate={updateActiveDate}
        onClose={() => setCalendarVisible(false)}
      />

      <TransactionActionMenuModal
        transaction={actionMenuTx}
        onClose={() => setActionMenuTx(null)}
        onEdit={onEditTransaction}
        onDuplicate={onDuplicateTransaction}
        onDelete={handleDelete}
        onOpenCollaborativeSource={onOpenCollaborativeSource}
      />
    </View>
  );
};

const createStyles = (themeColors: typeof colors, isDark: boolean) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: isDark ? '#000000' : '#F2F3F7',
    },
    header: {
      paddingHorizontal: 20,
      paddingBottom: 12,
      backgroundColor: isDark ? '#000000' : '#FFFFFF',
    },
    sheetHeader: {
      paddingTop: 6,
      paddingHorizontal: 20,
      paddingBottom: 10,
      backgroundColor: isDark ? '#000000' : '#FAFCFF',
    },
    sheetTopLabel: {
      fontSize: 10.5,
      fontWeight: '800',
      letterSpacing: 1.2,
      color: isDark ? 'rgba(255, 255, 255, 0.56)' : '#64748B',
      marginBottom: 2,
    },
    sheetTitle: {
      fontSize: 26,
      fontWeight: '900',
      color: isDark ? '#FFFFFF' : '#031D44',
      letterSpacing: -0.6,
    },
    topNavRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    headerLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      flex: 1,
    },
    backBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: isDark ? 'rgba(255, 255, 255, 0.09)' : '#EDF3FA',
    },
    closeBtn: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: isDark ? '#1C1C1E' : '#F1F5F9',
      marginLeft: 10,
    },
    headerTitleBlock: {
      flex: 1,
    },
    headerCaption: {
      fontSize: 10.5,
      fontWeight: '700',
      color: isDark ? '#A1A1AA' : colors.textSecondary,
      letterSpacing: 1.1,
      marginBottom: 2,
    },
    headerTitle: {
      fontSize: 22,
      fontWeight: '900',
      color: isDark ? '#FFFFFF' : '#0F172A',
      letterSpacing: -0.5,
    },
    tabSwitcher: {
      flexDirection: 'row',
      backgroundColor: isDark ? '#1C1C1E' : '#F1F5F9',
      borderRadius: 12,
      padding: 3,
      gap: 4,
    },
    tabBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 8,
      borderRadius: 10,
      gap: 6,
    },
    tabBtnActive: {
      backgroundColor: isDark ? '#27272A' : '#FFFFFF',
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: isDark ? 0.2 : 0.06,
      shadowRadius: 3,
      elevation: 2,
    },
    tabBtnText: {
      fontSize: 13,
      fontWeight: '600',
      color: isDark ? '#A1A1AA' : '#64748B',
    },
    tabBtnTextActive: {
      color: isDark ? '#FFFFFF' : '#0F172A',
      fontWeight: '700',
    },
    searchRow: {
      flexDirection: 'row',
      paddingHorizontal: 20,
      paddingTop: 14,
      gap: 10,
      marginBottom: 10,
    },
    searchBar: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      height: 48,
      backgroundColor: isDark ? '#000000' : 'rgba(241, 245, 249, 0.95)',
      borderRadius: 999,
      paddingHorizontal: 18,
      gap: 10,
      borderWidth: 1,
      borderColor: isDark
        ? 'rgba(255, 255, 255, 0.2)'
        : 'rgba(255, 255, 255, 0.95)',
      shadowColor: isDark ? '#000000' : '#64748B',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: isDark ? 0 : 0.14,
      shadowRadius: 10,
      elevation: isDark ? 0 : 3,
    },
    searchInput: {
      flex: 1,
      fontSize: 13.5,
      color: isDark ? '#FFFFFF' : '#0F172A',
      padding: 0,
    },
    filterToggleBtn: {
      width: 48,
      height: 48,
      borderRadius: 24,
      backgroundColor: isDark ? '#000000' : '#F3F6FC',
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.20)' : '#DCE3F0',
    },
    filterToggleBtnActive: {
      backgroundColor: isDark ? '#F58A07' : colors.navyPrimary,
      borderColor: isDark ? '#F58A07' : colors.navyPrimary,
    },
    accountPillsContent: {
      flexGrow: 1,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: 20,
      paddingTop: 2,
      paddingBottom: 12,
      gap: 8,
    },
    accountPill: {
      paddingHorizontal: 16,
      paddingVertical: 7,
      borderRadius: 999,
      backgroundColor: isDark ? '#000000' : '#F3F6FC',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.20)' : '#DCE3F0',
    },
    accountPillActive: {
      backgroundColor: isDark ? '#F58A07' : colors.navyPrimary,
      borderColor: isDark ? '#F58A07' : colors.navyPrimary,
    },
    accountPillText: {
      fontSize: 12.5,
      fontWeight: '600',
      color: isDark ? 'rgba(255, 255, 255, 0.78)' : '#475569',
    },
    accountPillTextActive: {
      fontWeight: '700',
      color: isDark ? '#000000' : '#FFFFFF',
    },
    filterDrawer: {
      backgroundColor: isDark ? '#1C1C1E' : '#FFFFFF',
      marginHorizontal: 20,
      padding: 14,
      borderRadius: 16,
      marginBottom: 10,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.16)' : '#E2E8F0',
    },
    drawerSectionTitle: {
      fontSize: 11,
      fontWeight: '700',
      color: isDark ? '#A1A1AA' : '#64748B',
      marginBottom: 6,
    },
    drawerChipsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
      marginBottom: 12,
    },
    drawerChip: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 10,
      backgroundColor: isDark ? '#27272A' : '#F1F5F9',
    },
    drawerChipActive: {
      backgroundColor: colors.bluePrimary,
    },
    drawerChipText: {
      fontSize: 11.5,
      fontWeight: '600',
      color: isDark ? '#D4D4D8' : '#334155',
    },
    drawerChipTextActive: {
      color: '#FFFFFF',
      fontWeight: '700',
    },
    activeChipsWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      paddingHorizontal: 20,
      gap: 6,
      marginBottom: 10,
      alignItems: 'center',
    },
    removableChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.bluePrimary,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 10,
    },
    removableChipText: {
      fontSize: 11,
      fontWeight: '600',
      color: '#FFFFFF',
    },
    clearAllText: {
      fontSize: 11.5,
      fontWeight: '700',
      color: colors.bluePrimary,
      marginLeft: 4,
    },
    listContent: {
      paddingHorizontal: 20,
      paddingTop: 4,
    },
    txCard: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: isDark ? '#1C1C1E' : '#FFFFFF',
      borderRadius: 16,
      padding: 12,
      marginBottom: 8,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.16)' : '#F1F5F9',
    },
    catIconCircle: {
      width: 40,
      height: 40,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 12,
    },
    txInfo: {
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
      padding: 3,
    },
    loadMoreBtn: {
      paddingVertical: 12,
      borderRadius: 12,
      backgroundColor: isDark ? '#1C1C1E' : '#FFFFFF',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.16)' : '#E2E8F0',
      alignItems: 'center',
      marginTop: 8,
    },
    loadMoreBtnText: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.bluePrimary,
    },
    centerContainer: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 32,
      paddingVertical: 60,
    },
    loadingText: {
      marginTop: 12,
      fontSize: 13,
      color: isDark ? '#A1A1AA' : '#64748B',
    },
    errorTitle: {
      fontSize: 16,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#0F172A',
      marginTop: 12,
      marginBottom: 4,
    },
    errorSubtitle: {
      fontSize: 12.5,
      color: isDark ? '#A1A1AA' : '#64748B',
      textAlign: 'center',
      marginBottom: 16,
    },
    retryBtn: {
      backgroundColor: colors.bluePrimary,
      paddingHorizontal: 18,
      paddingVertical: 9,
      borderRadius: 12,
    },
    retryBtnText: {
      color: '#FFFFFF',
      fontSize: 13,
      fontWeight: '700',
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
    insightsScroll: {
      paddingHorizontal: 20,
      paddingTop: 14,
    },
    periodTabsScroll: {
      flexDirection: 'row',
      gap: 8,
      marginBottom: 14,
    },
    periodTab: {
      paddingHorizontal: 14,
      paddingVertical: 7,
      borderRadius: 12,
      backgroundColor: isDark ? '#1C1C1E' : '#FFFFFF',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.16)' : '#E2E8F0',
    },
    periodTabActive: {
      backgroundColor: colors.bluePrimary,
      borderColor: colors.bluePrimary,
    },
    periodTabText: {
      fontSize: 12,
      fontWeight: '600',
      color: isDark ? '#A1A1AA' : '#64748B',
    },
    periodTabTextActive: {
      color: '#FFFFFF',
      fontWeight: '700',
    },
    periodNavigator: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: isDark ? '#1C1C1E' : '#FFFFFF',
      borderRadius: 16,
      paddingHorizontal: 16,
      paddingVertical: 10,
      marginBottom: 16,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.16)' : '#E2E8F0',
    },
    navArrow: {
      padding: 6,
    },
    periodNavigatorText: {
      fontSize: 14,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    fySubtext: {
      fontSize: 10,
      color: isDark ? '#A1A1AA' : '#64748B',
      marginTop: 2,
    },
    summaryGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
      marginBottom: 16,
    },
    summaryCard: {
      width: '48%',
      backgroundColor: isDark ? '#1C1C1E' : '#FFFFFF',
      borderRadius: 16,
      padding: 14,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.16)' : '#E2E8F0',
    },
    summaryLabel: {
      fontSize: 11,
      fontWeight: '600',
      color: isDark ? '#A1A1AA' : '#64748B',
      marginBottom: 6,
    },
    summaryAmount: {
      fontSize: 16,
      fontWeight: '900',
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    chartCard: {
      backgroundColor: isDark ? '#1C1C1E' : '#FFFFFF',
      borderRadius: 18,
      padding: 16,
      marginBottom: 16,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.16)' : '#E2E8F0',
    },
    chartTitle: {
      fontSize: 14,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#0F172A',
      marginBottom: 14,
    },
    barItem: {
      marginBottom: 12,
    },
    barLabelRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginBottom: 4,
    },
    barCategoryName: {
      fontSize: 12,
      fontWeight: '700',
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    barAmount: {
      fontSize: 11.5,
      fontWeight: '600',
      color: isDark ? '#A1A1AA' : '#64748B',
    },
    barTrack: {
      height: 8,
      borderRadius: 4,
      backgroundColor: isDark ? '#27272A' : '#F1F5F9',
      overflow: 'hidden',
    },
    barFill: {
      height: 8,
      borderRadius: 4,
    },
    trendList: {
      gap: 10,
    },
    trendRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    trendLabel: {
      width: 50,
      fontSize: 11,
      fontWeight: '600',
      color: isDark ? '#A1A1AA' : '#64748B',
    },
    trendBarFill: {
      flex: 1,
      height: 6,
      backgroundColor: isDark ? '#27272A' : '#F1F5F9',
      borderRadius: 3,
    },
    trendValue: {
      width: 60,
      textAlign: 'right',
      fontSize: 11.5,
      fontWeight: '700',
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    chartEmpty: {
      paddingVertical: 24,
      alignItems: 'center',
    },
    chartEmptyText: {
      fontSize: 12.5,
      color: isDark ? '#A1A1AA' : '#64748B',
    },
    bottomNavWrapper: {
      position: 'absolute',
      left: 0,
      right: 0,
      alignItems: 'center',
      zIndex: 100,
    },
    bottomNavCapsule: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: isDark ? 'rgba(0, 0, 0, 0.96)' : 'rgba(255, 255, 255, 0.94)',
      borderRadius: 36,
      height: 58,
      paddingHorizontal: 10,
      minWidth: 270,
      maxWidth: 340,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.20)' : 'rgba(226, 232, 240, 0.95)',
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 10 },
      shadowOpacity: 0.14,
      shadowRadius: 22,
      elevation: 10,
    },
    bottomNavArrow: {
      width: 38,
      height: 38,
      borderRadius: 19,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#F1F5F9',
    },
    bottomNavArrowDisabled: {
      opacity: 0.45,
    },
    bottomNavDateBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 1,
      gap: 7,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 20,
    },
    bottomNavDateText: {
      fontSize: 13.5,
      fontWeight: '700',
      color: isDark ? '#FFFFFF' : colors.navyDeep,
    },
  });
