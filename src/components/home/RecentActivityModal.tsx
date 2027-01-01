import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { transactionsApi } from '../../api/transactions';
import { Transaction, TransactionType } from '../../api/types';
import { useTheme } from '../../context/ThemeContext';
import { queryClient } from '../../state/queryClient';
import {
  formatTransactionDateGroup,
  formatTransactionTime,
  toLocalDateKey,
} from '../../utils/date';
import { transactionMetaLine } from '../../utils/refunds';
import { AccountPageSheetModal } from '../common/AccountPageSheetModal';
import { HistorySkeleton } from '../common/Skeleton';
import { TransactionActionMenuModal } from '../finance/TransactionActionMenuModal';
import { AppIcon } from '../icons/AppIcon';
import { getCategoryIconConfig } from '../icons/categoryIcons';

interface DaySection {
  key: string;
  label: string;
  count: number;
  items: Transaction[];
}

interface RecentActivityModalProps {
  visible: boolean;
  onClose: () => void;
  onEditTransaction?: (tx: Transaction) => void;
  onOpenCollaborativeSource?: (tx: Transaction) => void;
}

function formatINR(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.abs(amount) : 0;
  return safe.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

function groupByLocalDay(items: Transaction[]): DaySection[] {
  const map = new Map<string, DaySection>();
  for (const tx of items) {
    const d = new Date(tx.incurredAt);
    const key = Number.isNaN(d.getTime()) ? 'recent' : toLocalDateKey(d);
    const existing = map.get(key);
    if (existing) {
      existing.items.push(tx);
      existing.count += 1;
    } else {
      map.set(key, {
        key,
        label: Number.isNaN(d.getTime())
          ? 'Recent'
          : formatTransactionDateGroup(tx.incurredAt),
        count: 1,
        items: [tx],
      });
    }
  }
  return Array.from(map.values());
}

export const RecentActivityModal: React.FC<RecentActivityModalProps> = ({
  visible,
  onClose,
  onEditTransaction,
  onOpenCollaborativeSource,
}) => {
  const insets = useSafeAreaInsets();
  const { isDark } = useTheme();
  const styles = useMemo(() => createStyles(isDark), [isDark]);

  const [items, setItems] = useState<Transaction[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [menuTx, setMenuTx] = useState<Transaction | null>(null);

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const fetchFeed = useCallback(
    async (mode: 'initial' | 'refresh' | 'more', cursor?: string | null) => {
      if (mode === 'initial') setLoading(true);
      else if (mode === 'refresh') setRefreshing(true);
      else setLoadingMore(true);

      if (mode !== 'more') setError(null);

      try {
        const res = await transactionsApi.getTransactions({
          limit: 30,
          sort: 'date_desc',
          cursor: mode === 'more' ? cursor ?? undefined : undefined,
        });

        if (!isMountedRef.current) return;
        const pageItems = Array.isArray(res?.items) ? res.items : [];
        if (mode === 'more') {
          setItems((prev) => {
            const seen = new Set(prev.map((t) => t.id));
            return [...prev, ...pageItems.filter((t) => !seen.has(t.id))];
          });
        } else {
          setItems(pageItems);
        }
        setNextCursor(res?.nextCursor ?? null);
        setHasMore(Boolean(res?.hasMore && res?.nextCursor));
      } catch (err: any) {
        if (!isMountedRef.current) return;
        setError(err?.message || 'Unable to load activity right now.');
      } finally {
        if (!isMountedRef.current) return;
        setLoading(false);
        setRefreshing(false);
        setLoadingMore(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!visible) return;
    fetchFeed('initial');
  }, [visible, fetchFeed]);

  // Keep feed fresh when transactions mutate elsewhere while open
  useEffect(() => {
    if (!visible) return;
    const unsub = queryClient.subscribe(['transactions'], () => {
      const entry = queryClient.getEntry(['transactions']);
      if (entry.isStale) fetchFeed('refresh');
    });
    return () => unsub();
  }, [visible, fetchFeed]);

  const sections = useMemo(() => groupByLocalDay(items), [items]);
  const isBusy = loading || refreshing;

  const handleLoadMore = useCallback(() => {
    if (!hasMore || loadingMore || isBusy || !nextCursor) return;
    fetchFeed('more', nextCursor);
  }, [hasMore, loadingMore, isBusy, nextCursor, fetchFeed]);

  const renderSection = ({ item: section }: { item: DaySection }) => (
    <View style={styles.sectionBlock}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>{section.label.toUpperCase()}</Text>
        <Text style={styles.sectionCount}>
          {section.count} {section.count === 1 ? 'activity' : 'activities'}
        </Text>
      </View>

      <View style={styles.groupCard}>
        {section.items.map((tx, idx) => {
          const isPositive =
            tx.type === TransactionType.INCOME ||
            tx.type === TransactionType.REFUND ||
            tx.type === TransactionType.REIMBURSEMENT ||
            tx.type === TransactionType.CASHBACK;
          const isNeutral =
            tx.type === TransactionType.TRANSFER ||
            tx.type === TransactionType.ADJUSTMENT;
          const catConfig = getCategoryIconConfig(tx.category || '', isDark);
          const timeLabel = formatTransactionTime(tx.incurredAt);
          const meta = transactionMetaLine(tx, {
            title: tx.merchant || tx.category,
          });

          const amountColor = isPositive
            ? '#16A34A'
            : isNeutral
            ? isDark
              ? 'rgba(255, 255, 255, 0.78)'
              : '#475569'
            : isDark
            ? '#FFFFFF'
            : '#031D44';

          const sign = isPositive ? '+' : isNeutral ? '' : '−';

          return (
            <TouchableOpacity
              key={tx.id || `${section.key}-${idx}`}
              delayPressIn={0}
              activeOpacity={0.78}
              delayLongPress={300}
              onLongPress={() => setMenuTx(tx)}
              style={[
                styles.row,
                idx < section.items.length - 1 && styles.rowDivider,
              ]}
            >
              <View
                style={[
                  styles.iconCircle,
                  { backgroundColor: catConfig.backgroundColor },
                ]}
              >
                <AppIcon
                  name={catConfig.iconName}
                  size={16}
                  color={catConfig.iconColor}
                />
              </View>

              <View style={styles.textCol}>
                <View style={styles.titleLine}>
                  <Text style={styles.titleText} numberOfLines={1}>
                    {tx.merchant || tx.category || 'Transaction'}
                  </Text>
                  {timeLabel ? (
                    <Text style={styles.timeText}>{timeLabel}</Text>
                  ) : null}
                </View>
                <Text style={styles.metaText} numberOfLines={1}>
                  {meta}
                </Text>
              </View>

              <Text style={[styles.amountText, { color: amountColor }]} numberOfLines={1}>
                {sign}₹{formatINR(tx.amount)}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );

  return (
    <AccountPageSheetModal
      visible={visible}
      onClose={onClose}
      topLabel="ACTIVITY FEED"
      title="Recent Activity"
    >
      {isBusy ? (
        <View style={styles.skeletonWrap}>
          <HistorySkeleton count={7} />
        </View>
      ) : error && items.length === 0 ? (
        <View style={styles.centerBox}>
          <AppIcon name="CircleAlert" size={34} color="#EF4444" />
          <Text style={styles.emptyTitle}>Couldn't load activity</Text>
          <Text style={styles.emptySubtitle}>{error}</Text>
          <TouchableOpacity
            delayPressIn={0}
            activeOpacity={0.8}
            style={styles.retryBtn}
            onPress={() => fetchFeed('initial')}
          >
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={sections}
          keyExtractor={(s) => s.key}
          renderItem={renderSection}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: Math.max(insets.bottom, 20) + 24 },
            sections.length === 0 && { flexGrow: 1, justifyContent: 'center' },
          ]}
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.4}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => fetchFeed('refresh')}
              colors={[isDark ? '#F58A07' : '#084887', '#10B981']}
              tintColor={isDark ? '#F58A07' : '#084887'}
              progressBackgroundColor={isDark ? '#18181B' : '#FFFFFF'}
            />
          }
          ListEmptyComponent={
            <View style={styles.centerBox}>
              <AppIcon
                name="ReceiptText"
                size={36}
                color={isDark ? '#52525B' : '#94A3B8'}
              />
              <Text style={styles.emptyTitle}>No activity yet</Text>
              <Text style={styles.emptySubtitle}>
                Every expense, income, refund, and transfer will show up here.
              </Text>
            </View>
          }
          ListFooterComponent={
            loadingMore ? (
              <View style={styles.footerLoader}>
                <ActivityIndicator color={isDark ? '#F58A07' : '#084887'} />
              </View>
            ) : !hasMore && items.length > 0 ? (
              <Text style={styles.endLabel}>You're all caught up</Text>
            ) : undefined
          }
        />
      )}

      <TransactionActionMenuModal
        transaction={menuTx}
        onClose={() => setMenuTx(null)}
        onEdit={(tx) => {
          setMenuTx(null);
          onClose();
          onEditTransaction?.(tx);
        }}
        onOpenCollaborativeSource={
          onOpenCollaborativeSource
            ? (tx) => {
                setMenuTx(null);
                onClose();
                onOpenCollaborativeSource(tx);
              }
            : undefined
        }
      />
    </AccountPageSheetModal>
  );
};

const createStyles = (isDark: boolean) =>
  StyleSheet.create({
    skeletonWrap: {
      paddingHorizontal: 16,
      paddingTop: 8,
    },
    listContent: {
      paddingHorizontal: 16,
      paddingTop: 8,
      gap: 16,
    },
    sectionBlock: {
      gap: 8,
    },
    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 4,
    },
    sectionTitle: {
      fontSize: 11,
      fontWeight: '800',
      letterSpacing: 1.1,
      color: isDark ? 'rgba(255, 255, 255, 0.56)' : '#64748B',
    },
    sectionCount: {
      fontSize: 11,
      fontWeight: '600',
      color: isDark ? 'rgba(255, 255, 255, 0.38)' : '#94A3B8',
    },
    groupCard: {
      backgroundColor: isDark ? '#000000' : '#F3F6FC',
      borderRadius: 22,
      paddingHorizontal: 14,
      paddingVertical: 4,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.09)' : '#DCE3F0',
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 12,
      gap: 12,
    },
    rowDivider: {
      borderBottomWidth: 1,
      borderBottomColor: isDark ? 'rgba(255, 255, 255, 0.07)' : '#E2E8F0',
    },
    iconCircle: {
      width: 38,
      height: 38,
      borderRadius: 19,
      alignItems: 'center',
      justifyContent: 'center',
    },
    textCol: {
      flex: 1,
      minWidth: 0,
      gap: 2,
    },
    titleLine: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    titleText: {
      fontSize: 14.5,
      fontWeight: '700',
      color: isDark ? '#FFFFFF' : '#031D44',
      flexShrink: 1,
    },
    timeText: {
      fontSize: 11,
      fontWeight: '500',
      color: isDark ? 'rgba(255, 255, 255, 0.42)' : '#94A3B8',
    },
    metaText: {
      fontSize: 12,
      color: isDark ? 'rgba(255, 255, 255, 0.56)' : '#64748B',
      fontWeight: '500',
    },
    amountText: {
      fontSize: 14.5,
      fontWeight: '800',
      fontVariant: ['tabular-nums'],
    },
    centerBox: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 32,
      gap: 8,
    },
    emptyTitle: {
      fontSize: 16,
      fontWeight: '700',
      color: isDark ? '#FFFFFF' : '#031D44',
      marginTop: 4,
    },
    emptySubtitle: {
      fontSize: 13,
      color: isDark ? 'rgba(255, 255, 255, 0.56)' : '#64748B',
      textAlign: 'center',
      lineHeight: 19,
    },
    retryBtn: {
      marginTop: 8,
      paddingHorizontal: 22,
      paddingVertical: 10,
      borderRadius: 999,
      backgroundColor: isDark ? '#F58A07' : '#084887',
    },
    retryText: {
      fontSize: 13.5,
      fontWeight: '700',
      color: isDark ? '#000000' : '#FFFFFF',
    },
    footerLoader: {
      paddingVertical: 16,
      alignItems: 'center',
    },
    endLabel: {
      textAlign: 'center',
      fontSize: 12,
      fontWeight: '600',
      color: isDark ? 'rgba(255, 255, 255, 0.35)' : '#94A3B8',
      paddingVertical: 12,
    },
  });
