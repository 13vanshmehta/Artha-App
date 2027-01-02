import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Account } from '../../api/types';
import { getSegmentColors, getSurfaces } from '../../theme/surfaces';
import { formatINR } from '../../utils/rupees';
import { AppIcon } from '../icons/AppIcon';
import { SkeletonBox } from '../common/Skeleton';
import { AccountWallet, AccountWalletSkeleton } from './AccountWallet';

const isJestEnv = () =>
  (globalThis as { process?: { env?: { NODE_ENV?: string } } }).process?.env?.NODE_ENV === 'test';

export interface SpendSegment {
  category: string;
  amount: number;
  percentage: number;
}

interface BalanceOverviewCardProps {
  totalBalance: number;
  accountCount: number;
  accounts?: Account[];
  /** Biggest categories this month, biggest first. */
  segments?: SpendSegment[];
  income: number;
  expenses: number;
  savingsRatePercent: number;
  isDark: boolean;
  replayKey?: number;
  onPressAccounts?: () => void;
  /** Opens one account's transactions. */
  onOpenAccountHistory?: (account: Account) => void;
  /** The account is set when its card is lifted out of the wallet. */
  onPressAddExpense?: (accountId?: string) => void;
  onPressAddIncome?: (accountId?: string) => void;
  onPressMore?: () => void;
  onPressSpent?: () => void;
  onPressIncome?: () => void;
}

/** Thick rounded bar split by category; whatever is left over stays grey. */
export const SegmentBar: React.FC<{ segments: SpendSegment[]; isDark: boolean; height?: number }> = ({
  segments,
  isDark,
  height = 12,
}) => {
  const palette = getSegmentColors(isDark);
  const shown = segments.filter((s) => s.percentage > 0);
  const used = shown.reduce((sum, s) => sum + s.percentage, 0);
  const rest = Math.max(0, 100 - used);
  const radius = height / 2;
  return (
    <View style={[styles.segmentRow, { height }]}>
      {shown.map((s, i) => (
        <View
          key={s.category}
          style={{ flex: Math.max(s.percentage, 4), borderRadius: radius, backgroundColor: palette[i % palette.length] }}
        />
      ))}
      {rest > 1 || shown.length === 0 ? (
        <View style={{ flex: Math.max(rest, 4), borderRadius: radius, backgroundColor: getSurfaces(isDark).track }} />
      ) : null}
    </View>
  );
};

/** Fills from the left when Home opens. */
const GrowIn: React.FC<{ replayKey: number; children: React.ReactNode }> = ({ replayKey, children }) => {
  const progress = useRef(new Animated.Value(isJestEnv() ? 1 : 0)).current;
  useEffect(() => {
    if (isJestEnv()) return;
    progress.setValue(0);
    Animated.timing(progress, {
      toValue: 1,
      duration: 700,
      delay: 260,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [replayKey, progress]);
  return <Animated.View style={[styles.growIn, { transform: [{ scaleX: progress }] }]}>{children}</Animated.View>;
};

const BalanceOverviewCardComponent: React.FC<BalanceOverviewCardProps> = ({
  totalBalance,
  accountCount,
  accounts = [],
  segments = [],
  income,
  expenses,
  savingsRatePercent,
  isDark,
  replayKey = 0,
  onPressAccounts,
  onOpenAccountHistory,
  onPressAddExpense,
  onPressAddIncome,
  onPressMore,
  onPressSpent,
  onPressIncome,
}) => {
  const s = getSurfaces(isDark);
  const savedPercent = Math.max(0, Math.min(100, savingsRatePercent));

  return (
    <View style={styles.wrapper}>
      <AccountWallet
        totalBalance={totalBalance}
        accountCount={accountCount}
        accounts={accounts}
        isDark={isDark}
        replayKey={replayKey}
        onManageAccounts={onPressAccounts}
        onOpenAccountHistory={onOpenAccountHistory}
        onAddExpense={onPressAddExpense}
        onAddIncome={onPressAddIncome}
        onPressMore={onPressMore}
      />

      <View style={styles.tiles}>
        <TouchableOpacity
          style={[styles.tile, { backgroundColor: s.card, borderColor: s.cardBorder }]}
          activeOpacity={0.8}
          delayPressIn={0}
          onPress={onPressSpent}
          accessibilityRole="button"
          accessibilityLabel="View spending insights"
        >
          <View style={styles.tileHeader}>
            <Text style={[styles.tileTitle, { color: s.ink }]}>Spendings</Text>
            <AppIcon name="ChevronRight" size={17} color={s.muted} />
          </View>
          <View style={[styles.tilePanel, { backgroundColor: s.panel }]}>
            <Text style={[styles.tileText, { color: s.muted }]}>You spent</Text>
            <Text style={[styles.tileAmount, { color: s.ink }]} numberOfLines={1} adjustsFontSizeToFit>
              {expenses < 0 ? '−' : ''}₹{formatINR(expenses)}
            </Text>
            <Text style={[styles.tileText, { color: s.muted }]}>this month</Text>
            <View style={styles.tileBar}>
              <GrowIn replayKey={replayKey}>
                <SegmentBar segments={segments} isDark={isDark} />
              </GrowIn>
            </View>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tile, { backgroundColor: s.card, borderColor: s.cardBorder }]}
          activeOpacity={0.8}
          delayPressIn={0}
          onPress={onPressIncome}
          accessibilityRole="button"
          accessibilityLabel="View income insights"
        >
          <View style={styles.tileHeader}>
            <Text style={[styles.tileTitle, { color: s.ink }]}>Income</Text>
            <AppIcon name="ChevronRight" size={17} color={s.muted} />
          </View>
          <View style={[styles.tilePanel, { backgroundColor: s.panel }]}>
            <Text style={[styles.tileText, { color: s.muted }]}>You received</Text>
            <Text style={[styles.tileAmount, { color: s.ink }]} numberOfLines={1} adjustsFontSizeToFit>
              ₹{formatINR(income)}
            </Text>
            <Text style={[styles.tileText, { color: s.muted }]} numberOfLines={1}>
              {income > 0 ? `${savedPercent}% kept so far` : 'this month'}
            </Text>
            <View style={[styles.tileBar, styles.savedTrack, { backgroundColor: s.track }]}>
              {income > 0 && savedPercent > 0 ? (
                <GrowIn replayKey={replayKey}>
                  <View style={[styles.savedFill, { width: `${savedPercent}%`, backgroundColor: s.green }]} />
                </GrowIn>
              ) : null}
            </View>
          </View>
        </TouchableOpacity>
      </View>
    </View>
  );
};

export const BalanceOverviewCard = React.memo(BalanceOverviewCardComponent);

/** Loading state with the same wallet and two tiles. */
export const BalanceOverviewCardSkeleton: React.FC<{ isDark: boolean; accountCount?: number }> = ({
  isDark,
  accountCount = 2,
}) => {
  const s = getSurfaces(isDark);
  return (
    <View style={styles.wrapper}>
      <AccountWalletSkeleton isDark={isDark} accountCount={accountCount} />
      <View style={styles.tiles}>
        {[0, 1].map((i) => (
          <View key={i} style={[styles.tile, { backgroundColor: s.card, borderColor: s.cardBorder }]}>
            <View style={styles.tileHeader}>
              <SkeletonBox width={82} height={17} borderRadius={7} />
            </View>
            <View style={[styles.tilePanel, { backgroundColor: s.panel }]}>
              <SkeletonBox width={64} height={12} borderRadius={6} />
              <SkeletonBox width={92} height={20} borderRadius={7} style={{ marginVertical: 7 }} />
              <SkeletonBox width={70} height={12} borderRadius={6} />
              <SkeletonBox width="100%" height={12} borderRadius={6} style={{ marginTop: 14 }} />
            </View>
          </View>
        ))}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: { width: '100%', marginBottom: 14 },
  growIn: { transformOrigin: 'left' },
  tiles: { flexDirection: 'row', gap: 12, marginTop: 14 },
  tile: { flex: 1, borderRadius: 26, borderWidth: 1, padding: 8 },
  tileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 8,
    paddingTop: 7,
    paddingBottom: 10,
  },
  tileTitle: { fontSize: 17, fontWeight: '700', letterSpacing: -0.3 },
  tilePanel: { borderRadius: 19, padding: 13 },
  tileText: { fontSize: 13.5, lineHeight: 18 },
  tileAmount: { fontSize: 20, lineHeight: 26, fontWeight: '700', letterSpacing: -0.4, fontVariant: ['tabular-nums'] },
  tileBar: { marginTop: 12 },
  segmentRow: { flexDirection: 'row', gap: 3 },
  savedTrack: { height: 12, borderRadius: 6, overflow: 'hidden' },
  savedFill: { height: 12, borderRadius: 6 },
});
