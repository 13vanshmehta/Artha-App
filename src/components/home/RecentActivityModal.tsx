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
import { Transaction } from '../../api/types';
import { useTheme } from '../../context/ThemeContext';
import { queryClient } from '../../state/queryClient';
import { getSurfaces } from '../../theme/surfaces';
import { formatTransactionDateGroup, toLocalDateKey } from '../../utils/date';
import { AccountPageSheetModal } from '../common/AccountPageSheetModal';
import { HistorySkeleton } from '../common/Skeleton';
import { TransactionActionMenuModal } from '../finance/TransactionActionMenuModal';
import { TRANSACTION_ROW_GAP, TransactionRow } from '../finance/TransactionRow';
import { AppIcon } from '../icons/AppIcon';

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
  const surfaces = getSurfaces(isDark);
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
        <Text style={styles.sectionTitle}>{section.label}</Text>
        <Text style={styles.sectionCount}>
          {section.count} {section.count === 1 ? 'activity' : 'activities'}
        </Text>
      </View>

      <View style={styles.groupCard}>
        {section.items.map((tx) => (
          <TransactionRow key={tx.id} transaction={tx} isDark={isDark} onPress={setMenuTx} timeOnly />
        ))}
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
              colors={[surfaces.ink]}
              tintColor={surfaces.ink}
              progressBackgroundColor={surfaces.panel}
            />
          }
          ListEmptyComponent={
            <View style={styles.centerBox}>
              <AppIcon
                name="ReceiptText"
                size={36}
                color={surfaces.muted}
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
                <ActivityIndicator color={surfaces.ink} />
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

const createStyles = (isDark: boolean) => {
  const t = getSurfaces(isDark);
  return StyleSheet.create({
    skeletonWrap: { paddingHorizontal: 16, paddingTop: 8 },
    listContent: { paddingHorizontal: 16, paddingTop: 8, gap: 16 },
    sectionBlock: { gap: 8 },
    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 4,
    },
    sectionTitle: { fontSize: 16, fontWeight: '500', color: t.ink },
    sectionCount: { fontSize: 13, color: t.muted },
    groupCard: { gap: TRANSACTION_ROW_GAP },
    centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 8 },
    emptyTitle: { fontSize: 17, fontWeight: '700', color: t.ink, marginTop: 4 },
    emptySubtitle: { fontSize: 14, color: t.muted, textAlign: 'center', lineHeight: 20 },
    retryBtn: {
      marginTop: 8,
      paddingHorizontal: 22,
      paddingVertical: 12,
      borderRadius: 999,
      backgroundColor: t.solid,
    },
    retryText: { fontSize: 15, fontWeight: '700', color: t.onSolid },
    footerLoader: { paddingVertical: 16, alignItems: 'center' },
    endLabel: { textAlign: 'center', fontSize: 13, color: t.muted, paddingVertical: 12 },
  });
};
