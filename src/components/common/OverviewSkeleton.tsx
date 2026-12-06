import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { SkeletonBox } from './Skeleton';

interface OverviewSkeletonProps {
  accountCount?: number;
  recentCount?: number;
}

export const OverviewSkeleton: React.FC<OverviewSkeletonProps> = ({
  accountCount = 2,
  recentCount = 3,
}) => {
  const { isDark } = useTheme();
  const styles = useMemo(() => createStyles(isDark), [isDark]);
  const accountCards = Array.from(
    { length: Math.min(Math.max(accountCount, 1), 3) },
    (_, i) => i,
  );
  const recentRows = Array.from(
    { length: Math.min(Math.max(recentCount, 1), 5) },
    (_, i) => i,
  );

  return (
    <View style={styles.container}>
      {/* Hero Balance Card Skeleton */}
      <View style={styles.heroCard}>
        <SkeletonBox width={110} height={12} borderRadius={6} />
        <SkeletonBox
          width={190}
          height={34}
          borderRadius={10}
          style={{ marginTop: 12 }}
        />
        <View style={styles.pillsRow}>
          <SkeletonBox width="48%" height={52} borderRadius={14} />
          <SkeletonBox width="48%" height={52} borderRadius={14} />
        </View>
      </View>

      {/* 4 Circular Action Buttons Skeleton */}
      <View style={styles.actionsRow}>
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={styles.actionItem}>
            <SkeletonBox width={54} height={54} borderRadius={27} />
            <SkeletonBox width={46} height={11} borderRadius={6} />
          </View>
        ))}
      </View>

      {/* Accounts Snapshot Strip Skeleton */}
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
              height={70}
              borderRadius={14}
            />
          ))}
        </View>
      </View>

      {/* Recent Activity Card Skeleton */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <SkeletonBox width={115} height={15} borderRadius={7} />
          <SkeletonBox width={50} height={14} borderRadius={7} />
        </View>
        {recentRows.map((i) => (
          <View key={i} style={styles.txRow}>
            <SkeletonBox width={36} height={36} borderRadius={18} />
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
  const surface = isDark ? '#0D0D0D' : '#FFFFFF';
  const cardHero = isDark ? '#0A0A0A' : '#E2E8F0';
  const border = isDark ? { borderWidth: 1, borderColor: '#1C1C1C' } : {};

  return StyleSheet.create({
    container: {
      paddingHorizontal: 16,
      paddingTop: 4,
      gap: 16,
    },
    heroCard: {
      backgroundColor: cardHero,
      borderRadius: 24,
      padding: 20,
      ...border,
    },
    pillsRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginTop: 16,
    },
    actionsRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingHorizontal: 10,
    },
    actionItem: {
      alignItems: 'center',
      gap: 8,
    },
    card: {
      backgroundColor: surface,
      borderRadius: 20,
      padding: 16,
      ...border,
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
