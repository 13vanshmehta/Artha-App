import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { queryClient } from '../../state/queryClient';
import { HomeDashboardData } from '../../api/types';
import { getSurfaces } from '../../theme/surfaces';
import { BalanceOverviewCardSkeleton } from '../home/BalanceOverviewCard';
import { SkeletonBox, TrackerSkeleton } from './Skeleton';

interface OverviewSkeletonProps {
  accountCount?: number;
  recentCount?: number;
}

/**
 * Loading state for Home: wallet, two tiles, the month chart and recent
 * transactions, in the same order as the real cards. HomeScreen supplies the
 * horizontal padding.
 */
export const OverviewSkeleton: React.FC<OverviewSkeletonProps> = ({ accountCount, recentCount }) => {
  const { isDark } = useTheme();
  const styles = useMemo(() => createStyles(isDark), [isDark]);

  // Cached counts keep the skeleton the same size as this user's real screen.
  const cachedAccounts = queryClient.getQueryData<unknown[]>(['accounts']);
  const cachedHome = queryClient.getQueryData<HomeDashboardData>(['home']);
  const accounts = accountCount ?? (Array.isArray(cachedAccounts) ? cachedAccounts.length : 2);
  const recent = recentCount ?? cachedHome?.recentTransactions?.length ?? 3;

  return (
    <View style={styles.container}>
      <BalanceOverviewCardSkeleton isDark={isDark} accountCount={accounts} />
      <View style={styles.card}>
        <View style={styles.header}>
          <SkeletonBox width={158} height={18} borderRadius={7} />
          <SkeletonBox width={88} height={34} borderRadius={17} />
        </View>
        <SkeletonBox width={170} height={32} borderRadius={10} />
        <SkeletonBox width="100%" height={10} borderRadius={5} style={{ marginTop: 14 }} />
        <SkeletonBox width="100%" height={162} borderRadius={20} style={{ marginTop: 40 }} />
      </View>
      <View style={[styles.header, styles.recentHeader]}>
        <SkeletonBox width={176} height={18} borderRadius={7} />
        <SkeletonBox width={74} height={34} borderRadius={17} />
      </View>
      <TrackerSkeleton count={Math.max(recent, 1)} />
    </View>
  );
};

const createStyles = (isDark: boolean) => {
  const t = getSurfaces(isDark);
  return StyleSheet.create({
    container: { width: '100%' },
    card: {
      backgroundColor: t.card,
      borderRadius: 28,
      borderWidth: 1,
      borderColor: t.cardBorder,
      padding: 18,
      marginBottom: 14,
    },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      minHeight: 34,
      marginBottom: 8,
    },
    recentHeader: { paddingHorizontal: 4, marginTop: 6 },
  });
};
