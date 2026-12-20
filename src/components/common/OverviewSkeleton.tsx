import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { queryClient } from '../../state/queryClient';
import { HomeDashboardData } from '../../api/types';
import { BalanceOverviewCardSkeleton } from '../home/BalanceOverviewCard';
import { SkeletonBox } from './Skeleton';

interface OverviewSkeletonProps {
  accountCount?: number;
  recentCount?: number;
}

/**
 * Pixel-matched Overview skeleton aligned 1:1 with HomeScreen:
 * - Reuses BalanceOverviewCardSkeleton (gradient hero, stacked wallet card, 2 bento tiles)
 * - 4 circular quick action buttons (58x58, primary first circle)
 * - Your Accounts horizontal 146px cards strip
 * - Spending by category card (segmented bar + 2 mini category cards)
 * - Recent Activity card with dividers and 36x36 icon circles
 *
 * Renders with zero extra horizontal padding because HomeScreen's slidingPageItem
 * already supplies `paddingHorizontal: 16`.
 */
export const OverviewSkeleton: React.FC<OverviewSkeletonProps> = ({
  accountCount,
  recentCount,
}) => {
  const { isDark } = useTheme();
  const styles = useMemo(() => createStyles(isDark), [isDark]);

  // Read cached counts per user so the skeleton body matches their real layout
  const cachedAccounts = queryClient.getQueryData<unknown[]>(['accounts']);
  const cachedHome = queryClient.getQueryData<HomeDashboardData>(['home']);

  const resolvedAccountCount =
    accountCount ?? (Array.isArray(cachedAccounts) ? cachedAccounts.length : 2);
  const resolvedRecentCount =
    recentCount ??
    (Array.isArray(cachedHome?.recentTransactions)
      ? cachedHome.recentTransactions.length
      : 3);

  const accountCards = Array.from(
    { length: Math.min(Math.max(resolvedAccountCount, 1), 3) },
    (_, i) => i,
  );
  const recentRows = Array.from(
    { length: Math.min(Math.max(resolvedRecentCount, 1), 5) },
    (_, i) => i,
  );

  return (
    <View style={styles.container}>
      {/* 1. Unified Hero Overview Card + 2 Compact Cashflow Tiles */}
      <BalanceOverviewCardSkeleton
        isDark={isDark}
        accountCount={resolvedAccountCount}
      />

      {/* 2. Four Floating Circular Quick Actions (matches exact 58x58 sizing & spacing) */}
      <View style={styles.actionsRow}>
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={styles.actionItem}>
            {i === 0 ? (
              <View style={styles.actionCirclePrimary}>
                <SkeletonBox width={22} height={22} borderRadius={11} tone="onDark" />
              </View>
            ) : (
              <View style={styles.actionCircleSecondary}>
                <SkeletonBox width={20} height={20} borderRadius={10} />
              </View>
            )}
            <SkeletonBox width={46} height={11} borderRadius={5} />
          </View>
        ))}
      </View>

      {/* 3. Your Accounts Horizontal Strip Skeleton (matches exact 146px mini cards) */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <SkeletonBox width={116} height={16} borderRadius={6} />
          <SkeletonBox width={64} height={13} borderRadius={6} />
        </View>
        <View style={styles.accountsStrip}>
          {accountCards.map((i) => (
            <View
              key={i}
              style={[
                styles.accountMiniCard,
                {
                  borderTopWidth: 3,
                  borderTopColor:
                    i === 0
                      ? isDark
                        ? 'rgba(245, 138, 7, 0.45)'
                        : 'rgba(245, 138, 7, 0.5)'
                      : i === 1
                      ? isDark
                        ? 'rgba(16, 185, 129, 0.4)'
                        : 'rgba(16, 185, 129, 0.45)'
                      : isDark
                      ? 'rgba(139, 92, 246, 0.4)'
                      : 'rgba(139, 92, 246, 0.45)',
                },
              ]}
            >
              <View style={styles.accountMiniTop}>
                <SkeletonBox width={30} height={30} borderRadius={10} />
                <SkeletonBox width={34} height={10} borderRadius={4} />
              </View>
              <SkeletonBox width="78%" height={13} borderRadius={5} />
              <SkeletonBox width="62%" height={15} borderRadius={5} style={{ marginTop: 6 }} />
            </View>
          ))}
        </View>
      </View>

      {/* 4. Spending by Category Skeleton (segmented bar + 2 mini category cards) */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <SkeletonBox width={152} height={16} borderRadius={6} />
          <SkeletonBox width={82} height={22} borderRadius={11} />
        </View>
        <SkeletonBox
          width="100%"
          height={10}
          borderRadius={5}
          style={{ marginBottom: 14 }}
        />
        <View style={styles.categoryCardRow}>
          {[0, 1].map((i) => (
            <View key={i} style={styles.categoryCard}>
              <View style={styles.categoryCardTop}>
                <SkeletonBox width={8} height={8} borderRadius={4} />
                <SkeletonBox width={68} height={12} borderRadius={5} />
              </View>
              <SkeletonBox width={74} height={15} borderRadius={5} />
            </View>
          ))}
        </View>
      </View>

      {/* 5. Recent Activity Card Skeleton (with dividers & 36x36 icons) */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={styles.activityHeaderLeft}>
            <SkeletonBox width={120} height={16} borderRadius={6} />
            <SkeletonBox width={66} height={11} borderRadius={5} />
          </View>
          <SkeletonBox width={52} height={13} borderRadius={6} />
        </View>
        <View style={styles.activityList}>
          {recentRows.map((i) => (
            <View
              key={i}
              style={[
                styles.txRow,
                i < recentRows.length - 1 && styles.txRowDivider,
              ]}
            >
              <SkeletonBox width={36} height={36} borderRadius={18} />
              <View style={styles.txMiddle}>
                <SkeletonBox width="56%" height={13} borderRadius={5} />
                <SkeletonBox width="38%" height={10} borderRadius={4} />
              </View>
              <SkeletonBox width={62} height={14} borderRadius={5} />
            </View>
          ))}
        </View>
      </View>
    </View>
  );
};

const createStyles = (isDark: boolean) => {
  const cardBg = isDark ? '#000000' : '#F3F6FC';
  const cardBorder = isDark ? 'rgba(255, 255, 255, 0.09)' : '#DCE3F0';
  const subCardBg = isDark ? '#000000' : '#FFFFFF';

  return StyleSheet.create({
    container: {
      width: '100%',
    },
    actionsRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      marginBottom: 18,
      paddingHorizontal: 6,
      gap: 10,
    },
    actionItem: {
      flex: 1,
      alignItems: 'center',
      gap: 7,
    },
    actionCirclePrimary: {
      width: 58,
      height: 58,
      borderRadius: 29,
      backgroundColor: isDark ? 'rgba(245, 138, 7, 0.35)' : 'rgba(8, 72, 135, 0.85)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    actionCircleSecondary: {
      width: 58,
      height: 58,
      borderRadius: 29,
      backgroundColor: isDark ? '#0F0F12' : '#FFFFFF',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.16)' : '#DCE3F0',
      alignItems: 'center',
      justifyContent: 'center',
    },
    card: {
      backgroundColor: cardBg,
      borderRadius: 24,
      padding: 18,
      marginBottom: 16,
      borderWidth: 1,
      borderColor: cardBorder,
    },
    cardHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 12,
    },
    accountsStrip: {
      flexDirection: 'row',
      gap: 10,
      paddingTop: 2,
      paddingBottom: 2,
      overflow: 'hidden',
    },
    accountMiniCard: {
      width: 146,
      padding: 13,
      borderRadius: 20,
      backgroundColor: subCardBg,
      borderWidth: 1,
      borderColor: cardBorder,
    },
    accountMiniTop: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 8,
    },
    categoryCardRow: {
      flexDirection: 'row',
      gap: 12,
    },
    categoryCard: {
      flex: 1,
      backgroundColor: subCardBg,
      borderRadius: 18,
      padding: 12,
      borderWidth: 1,
      borderColor: cardBorder,
      gap: 8,
    },
    categoryCardTop: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    activityHeaderLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    activityList: {
      marginTop: 2,
    },
    txRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingVertical: 10,
    },
    txRowDivider: {
      borderBottomWidth: 1,
      borderBottomColor: isDark ? '#1E1E1E' : '#F1F5F9',
    },
    txMiddle: {
      flex: 1,
      gap: 6,
    },
  });
};
