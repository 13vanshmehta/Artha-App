import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { queryClient } from '../../state/queryClient';
import { HomeDashboardData } from '../../api/types';
import { SkeletonBox } from './Skeleton';

interface OverviewSkeletonProps {
  accountCount?: number;
  recentCount?: number;
}

/**
 * Dynamic Overview skeleton matching BalanceOverviewCard (concentric ring +
 * footer stats), the 2 tinted Bento summary cards, quick actions, accounts,
 * and recent activity — automatically sized to the current user's cached data.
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
    accountCount ?? (Array.isArray(cachedAccounts) ? cachedAccounts.length : 1);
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
      {/* 1. Unified Hero Ring Card Skeleton (matches BalanceOverviewCard) */}
      <View style={styles.heroCard}>
        <View style={styles.heroTopRow}>
          <View style={{ gap: 6 }}>
            <SkeletonBox width={82} height={10} borderRadius={5} />
            <SkeletonBox width={110} height={22} borderRadius={7} />
          </View>
          <SkeletonBox width={92} height={30} borderRadius={15} />
        </View>

        <View style={styles.ringWrap}>
          <View style={styles.outerRing}>
            <View style={styles.innerRing}>
              <SkeletonBox width={84} height={12} borderRadius={6} />
              <SkeletonBox width={108} height={32} borderRadius={9} />
              <SkeletonBox width={64} height={11} borderRadius={5} />
              <SkeletonBox width={96} height={26} borderRadius={13} />
            </View>
          </View>
        </View>

        <View style={styles.footerDivider} />
        <View style={styles.footerRow}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={styles.footerStat}>
              <SkeletonBox width={58} height={10} borderRadius={5} />
              <SkeletonBox width={46} height={13} borderRadius={5} />
            </View>
          ))}
        </View>
      </View>

      {/* 2. Two Side-by-Side Tinted Bento Cards Skeleton */}
      <View style={styles.bentoRow}>
        <View style={[styles.bentoCard, styles.bentoLeft]}>
          <View style={styles.bentoTopRow}>
            <View style={{ gap: 5 }}>
              <SkeletonBox width={58} height={13} borderRadius={5} />
              <SkeletonBox width={44} height={13} borderRadius={5} />
            </View>
            <SkeletonBox width={34} height={34} borderRadius={11} />
          </View>
          <View style={{ gap: 6 }}>
            <SkeletonBox width={64} height={10} borderRadius={5} />
            <SkeletonBox width={88} height={22} borderRadius={7} />
          </View>
        </View>

        <View style={[styles.bentoCard, styles.bentoRight]}>
          <View style={styles.bentoTopRow}>
            <View style={{ gap: 5 }}>
              <SkeletonBox width={58} height={13} borderRadius={5} />
              <SkeletonBox width={52} height={13} borderRadius={5} />
            </View>
            <SkeletonBox width={34} height={34} borderRadius={11} />
          </View>
          <View style={{ gap: 6 }}>
            <SkeletonBox width={68} height={10} borderRadius={5} />
            <SkeletonBox width={88} height={22} borderRadius={7} />
          </View>
        </View>
      </View>

      {/* 3. Four Circular Quick Actions Skeleton */}
      <View style={styles.actionsRow}>
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={styles.actionItem}>
            <SkeletonBox width={54} height={54} borderRadius={27} />
            <SkeletonBox width={46} height={11} borderRadius={6} />
          </View>
        ))}
      </View>

      {/* 4. Dynamic Accounts Snapshot Strip Skeleton */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <SkeletonBox width={110} height={15} borderRadius={7} />
          <SkeletonBox width={65} height={14} borderRadius={7} />
        </View>
        <View style={styles.accountsRow}>
          {accountCards.map((i) => (
            <SkeletonBox
              key={i}
              width={accountCards.length === 1 ? '100%' : accountCards.length === 2 ? '48%' : '31%'}
              height={76}
              borderRadius={20}
            />
          ))}
        </View>
      </View>

      {/* 5. Dynamic Recent Activity Card Skeleton */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <SkeletonBox width={115} height={15} borderRadius={7} />
          <SkeletonBox width={50} height={14} borderRadius={7} />
        </View>
        {recentRows.map((i) => (
          <View key={i} style={styles.txRow}>
            <SkeletonBox width={38} height={38} borderRadius={19} />
            <View style={{ flex: 1, gap: 6 }}>
              <SkeletonBox width="55%" height={13} borderRadius={6} />
              <SkeletonBox width="35%" height={10} borderRadius={5} />
            </View>
            <SkeletonBox width={60} height={14} borderRadius={6} />
          </View>
        ))}
      </View>
    </View>
  );
};

const createStyles = (isDark: boolean) => {
  const cardBg = isDark ? '#000000' : '#F3F6FC';
  const cardBorder = isDark ? 'rgba(255, 255, 255, 0.09)' : '#DCE3F0';

  return StyleSheet.create({
    container: {
      paddingHorizontal: 16,
      paddingTop: 4,
      gap: 14,
    },
    heroCard: {
      backgroundColor: cardBg,
      borderRadius: 28,
      paddingTop: 20,
      paddingBottom: 18,
      paddingHorizontal: 20,
      borderWidth: 1,
      borderColor: cardBorder,
      alignItems: 'center',
    },
    heroTopRow: {
      width: '100%',
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
    },
    ringWrap: {
      marginVertical: 10,
      alignItems: 'center',
      justifyContent: 'center',
    },
    outerRing: {
      width: 208,
      height: 208,
      borderRadius: 104,
      borderWidth: 1.25,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.1)' : '#D8E0EE',
      backgroundColor: isDark ? 'rgba(255, 255, 255, 0.025)' : '#EBEEF6',
      alignItems: 'center',
      justifyContent: 'center',
    },
    innerRing: {
      width: 184,
      height: 184,
      borderRadius: 92,
      borderWidth: 2.5,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#CBD5E1',
      backgroundColor: isDark ? '#050507' : '#FFFFFF',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    footerDivider: {
      width: '100%',
      height: 1,
      backgroundColor: isDark ? 'rgba(255, 255, 255, 0.09)' : '#DCE3F0',
      marginTop: 6,
      marginBottom: 12,
    },
    footerRow: {
      width: '100%',
      flexDirection: 'row',
      justifyContent: 'space-around',
    },
    footerStat: {
      alignItems: 'center',
      gap: 5,
    },
    bentoRow: {
      flexDirection: 'row',
      gap: 12,
    },
    bentoCard: {
      flex: 1,
      borderRadius: 24,
      padding: 16,
      minHeight: 144,
      justifyContent: 'space-between',
      borderWidth: 1,
    },
    bentoLeft: {
      backgroundColor: isDark ? '#000000' : '#EDEFFD',
      borderColor: isDark ? 'rgba(129, 140, 248, 0.25)' : '#D7DCFA',
    },
    bentoRight: {
      backgroundColor: isDark ? '#000000' : '#E8F7F0',
      borderColor: isDark ? 'rgba(52, 211, 153, 0.25)' : '#C8EBDC',
    },
    bentoTopRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
    },
    actionsRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingHorizontal: 10,
      marginVertical: 2,
    },
    actionItem: {
      alignItems: 'center',
      gap: 8,
    },
    card: {
      backgroundColor: cardBg,
      borderRadius: 24,
      padding: 18,
      borderWidth: 1,
      borderColor: cardBorder,
    },
    cardHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    accountsRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginTop: 12,
    },
    txRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      marginTop: 14,
    },
  });
};
