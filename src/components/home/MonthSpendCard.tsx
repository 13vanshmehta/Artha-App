import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SpendGoalAnalysis, Transaction } from '../../api/types';
import { getSurfaces } from '../../theme/surfaces';
import { formatCompactINR, formatINR } from '../../utils/rupees';
import { MonthSpendChart } from './MonthSpendChart';
import { monthTotalsSoFar, runningTotals } from './monthSpendDays';

interface MonthSpendCardProps {
  monthLabel: string;
  expenses: number;
  monthSpendTrend?: Array<{ label: string; amount: number }>;
  /** What was spent on each day of last month. */
  lastMonthTrend?: Array<{ label: string; amount: number }>;
  recentTransactions?: Transaction[];
  spendGoalAnalysis?: SpendGoalAnalysis | null;
  isDark: boolean;
  onPressGoal?: () => void;
}

/** This month's spending: the total against the limit, and how it builds up next to last month. */
const MonthSpendCardComponent: React.FC<MonthSpendCardProps> = ({
  monthLabel,
  expenses,
  monthSpendTrend = [],
  lastMonthTrend = [],
  recentTransactions = [],
  spendGoalAnalysis,
  isDark,
  onPressGoal,
}) => {
  const s = getSurfaces(isDark);
  const now = new Date();
  const today = now.getDate();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const goal = spendGoalAnalysis && spendGoalAnalysis.monthlyLimit > 0 ? spendGoalAnalysis : null;

  const current = useMemo(
    () => monthTotalsSoFar(monthSpendTrend, recentTransactions, expenses, new Date()),
    // `today` adds the new day after midnight
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [monthSpendTrend, recentTransactions, expenses, today],
  );
  const previous = useMemo(
    () => (lastMonthTrend.some((d) => d.amount > 0) ? runningTotals(lastMonthTrend) : []),
    [lastMonthTrend],
  );

  const limit = goal ? formatCompactINR(goal.monthlyLimit) : '';
  const over = goal?.status === 'OVER_GOAL';
  const watch = goal?.status === 'WATCH_PACE';
  const limitColor = over ? s.coral : watch ? s.yellow : s.green;
  const limitTextColor = watch && !isDark ? '#A86A00' : limitColor;

  return (
    <View style={[styles.card, { backgroundColor: s.card, borderColor: s.cardBorder }]}>
      <View style={styles.header}>
        <Text style={[styles.sectionTitle, { color: s.ink }]}>Monthly Spending</Text>
        <TouchableOpacity
          style={[styles.headerPill, { backgroundColor: s.panel }]}
          activeOpacity={0.7}
          delayPressIn={0}
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          onPress={onPressGoal}
          accessibilityRole="button"
          accessibilityLabel={goal ? `Monthly spend limit ${limit}, tap to edit` : 'Set monthly spend limit'}
        >
          <Text style={[styles.headerPillText, { color: s.ink }]}>{goal ? 'Edit limit' : 'Set limit'}</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.amountRow}>
        <Text style={[styles.amount, { color: s.ink }]} numberOfLines={1} adjustsFontSizeToFit>
          {expenses < 0 ? '−' : ''}₹{formatINR(expenses)}
        </Text>
        <Text style={[styles.amountNote, { color: s.muted }]}>spent in {monthLabel}</Text>
      </View>

      {goal ? (
        <>
          <View style={[styles.limitTrack, { backgroundColor: s.track }]}>
            <View
              style={[
                styles.limitFill,
                { width: `${Math.max(0, Math.min(100, goal.usedPercent))}%`, backgroundColor: limitColor },
              ]}
            />
          </View>
          <View style={styles.limitRow}>
            <Text style={[styles.limitStrong, { color: limitTextColor }]}>
              ₹{formatINR(goal.remaining)} {over ? 'over' : 'left'}
            </Text>
            <Text style={[styles.limitText, { color: s.muted }]}>
              {Math.round(goal.usedPercent)}% of {limit} limit used
            </Text>
          </View>
        </>
      ) : null}

      <MonthSpendChart
        monthLabel={monthLabel}
        daysInMonth={daysInMonth}
        current={current}
        previous={previous}
        isDark={isDark}
      />
    </View>
  );
};

export const MonthSpendCard = React.memo(MonthSpendCardComponent);

const styles = StyleSheet.create({
  card: { borderRadius: 28, borderWidth: 1, padding: 18, marginBottom: 14 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 34 },
  sectionTitle: { fontSize: 18, fontWeight: '700', letterSpacing: -0.4 },
  headerPill: { height: 34, borderRadius: 17, paddingHorizontal: 14, justifyContent: 'center' },
  headerPillText: { fontSize: 13.5, fontWeight: '600' },
  amountRow: { flexDirection: 'row', alignItems: 'baseline', gap: 7, marginTop: 8 },
  amount: {
    flexShrink: 1,
    fontSize: 32,
    lineHeight: 40,
    fontWeight: '700',
    letterSpacing: -0.9,
    fontVariant: ['tabular-nums'],
  },
  amountNote: { fontSize: 14.5, fontWeight: '500' },
  limitTrack: { height: 10, borderRadius: 5, overflow: 'hidden', marginTop: 10 },
  limitFill: { height: 10, borderRadius: 5 },
  limitRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginTop: 8 },
  limitStrong: { fontSize: 14, fontWeight: '700' },
  limitText: { flexShrink: 1, fontSize: 13.5 },
});
