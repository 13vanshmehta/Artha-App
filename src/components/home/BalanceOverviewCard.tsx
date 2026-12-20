import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  LayoutChangeEvent,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, {
  Circle,
  Defs,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';
import {
  Account,
  SpendGoalAnalysis,
  Transaction,
  TransactionType,
} from '../../api/types';
import { AppIcon } from '../icons/AppIcon';
import { SkeletonBox } from '../common/Skeleton';

const isJestEnv = () =>
  (globalThis as { process?: { env?: { NODE_ENV?: string } } }).process?.env
    ?.NODE_ENV === 'test';

function formatINRParts(amount: number): { sign: string; whole: string; fraction: string } {
  const safe = Number.isFinite(amount) ? amount : 0;
  const sign = safe < 0 ? '−' : '';
  const fixed = Math.abs(safe).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const [whole, fraction] = fixed.split('.');
  return { sign, whole: whole || '0', fraction: fraction || '00' };
}

function formatINR(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(Math.abs(amount)) : 0;
  return safe.toLocaleString('en-IN');
}

function formatCompactINR(amount: number): string {
  const abs = Math.abs(amount);
  if (abs >= 100000) {
    const l = abs / 100000;
    return `₹${Number.isInteger(l) ? l : l.toFixed(1)}L`;
  }
  if (abs >= 1000) {
    const k = abs / 1000;
    return `₹${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return `₹${formatINR(abs)}`;
}

/**
 * Builds a silky, flowing cubic-bezier spline (Catmull-Rom tangent interpolation)
 * for the current month's daily net spend. Uses `/summary?period=THIS_MONTH` when
 * available, falling back to current-month EXPENSE/REFUND recent transactions.
 */
function buildMonthSpendPaths(
  monthSpendTrend: Array<{ label: string; amount: number }>,
  transactions: Transaction[],
  width: number,
  height: number,
): {
  linePath: string;
  areaPath: string;
  baselineY: number;
  endX: number;
  endY: number;
  peakX: number;
  peakY: number;
  showPeakDot: boolean;
  hasData: boolean;
  peakAmount: number;
} {
  const padX = 5;
  const padTop = 10;
  const padBottom = 8;
  const innerW = Math.max(width - padX * 2, 10);
  const innerH = Math.max(height - padTop - padBottom, 10);
  const baselineY = height - padBottom;

  const now = new Date();
  const curYear = now.getFullYear();
  const curMonth = now.getMonth();
  const todayDay = now.getDate();

  let rawValues: number[] = [];

  if (monthSpendTrend.length > 0) {
    const sliced = monthSpendTrend.slice(0, Math.max(todayDay, 2));
    rawValues = sliced.map((pt) => Math.max(0, Number.isFinite(pt.amount) ? pt.amount : 0));
  } else {
    const byDay = new Map<number, number>();
    for (const tx of transactions) {
      if (tx.type !== TransactionType.EXPENSE && tx.type !== TransactionType.REFUND) {
        continue;
      }
      const d = new Date(tx.incurredAt);
      if (Number.isNaN(d.getTime())) continue;
      if (d.getFullYear() !== curYear || d.getMonth() !== curMonth) continue;
      const day = d.getDate();
      const prev = byDay.get(day) ?? 0;
      byDay.set(day, tx.type === TransactionType.REFUND ? prev - tx.amount : prev + tx.amount);
    }
    if (byDay.size > 0) {
      const daysCount = Math.max(todayDay, 2);
      rawValues = Array.from({ length: daysCount }, (_, i) => Math.max(0, byDay.get(i + 1) ?? 0));
    }
  }

  const peakAmount = rawValues.length > 0 ? Math.max(...rawValues) : 0;

  if (rawValues.length < 2 || peakAmount <= 0) {
    const linePath = `M ${padX} ${baselineY} L ${padX + innerW} ${baselineY}`;
    const areaPath = `${linePath} L ${padX + innerW} ${height} L ${padX} ${height} Z`;
    return {
      linePath,
      areaPath,
      baselineY,
      endX: padX + innerW,
      endY: baselineY,
      peakX: padX + innerW,
      peakY: baselineY,
      showPeakDot: false,
      hasData: false,
      peakAmount: 0,
    };
  }

  // Light 3-tap smoothing turns jagged spikes into a fluid spend wave
  const values = rawValues.map((v, i) => {
    const prev = rawValues[Math.max(0, i - 1)];
    const next = rawValues[Math.min(rawValues.length - 1, i + 1)];
    return prev * 0.2 + v * 0.6 + next * 0.2;
  });

  const smoothMax = Math.max(...values, 1);
  const points = values.map((v, i) => {
    const x = padX + (i / Math.max(values.length - 1, 1)) * innerW;
    const norm = Math.max(0, Math.min(1, v / smoothMax));
    const y = padTop + (1 - norm) * innerH;
    return { x, y };
  });

  let peakIdx = 0;
  for (let i = 1; i < points.length; i++) {
    if (points[i].y < points[peakIdx].y) peakIdx = i;
  }

  const tension = 0.22;
  let linePath = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) * tension;
    const cp1y = Math.max(padTop - 2, Math.min(baselineY, p1.y + (p2.y - p0.y) * tension));
    const cp2x = p2.x - (p3.x - p1.x) * tension;
    const cp2y = Math.max(padTop - 2, Math.min(baselineY, p2.y - (p3.y - p1.y) * tension));

    linePath += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(
      1,
    )}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }

  const last = points[points.length - 1];
  const peak = points[peakIdx];
  const areaPath = `${linePath} L ${last.x.toFixed(1)} ${baselineY} L ${points[0].x.toFixed(
    1,
  )} ${baselineY} Z`;

  return {
    linePath,
    areaPath,
    baselineY,
    endX: last.x,
    endY: last.y,
    peakX: peak.x,
    peakY: peak.y,
    showPeakDot: peakIdx !== points.length - 1 && Math.abs(peak.x - last.x) > 18,
    hasData: true,
    peakAmount,
  };
}

interface BalanceOverviewCardProps {
  totalBalance: number;
  accountCount: number;
  accounts?: Account[];
  recentTransactions?: Transaction[];
  /** Current month's daily net spend series from `/summary?period=THIS_MONTH`. */
  monthSpendTrend?: Array<{ label: string; amount: number }>;
  /** Server-stored & analyzed monthly spending goal (null if not set). */
  spendGoalAnalysis?: SpendGoalAnalysis | null;
  /** Optional fallback limit in rupees when server analysis isn't supplied. */
  spendGoal?: number | null;
  monthLabel: string;
  income: number;
  expenses: number;
  netFlow: number;
  todaySpent: number;
  dailyPace?: number;
  savingsRatePercent: number;
  isDark: boolean;
  replayKey?: number;
  onPressAccounts?: () => void;
  onPressSpent?: () => void;
  onPressIncome?: () => void;
  onPressGoal?: () => void;
  onPressRefresh?: () => Promise<void> | void;
}

const BalanceOverviewCardComponent: React.FC<BalanceOverviewCardProps> = ({
  totalBalance,
  accountCount,
  accounts = [],
  recentTransactions = [],
  monthSpendTrend = [],
  spendGoalAnalysis = null,
  spendGoal = null,
  monthLabel,
  income,
  expenses,
  netFlow,
  todaySpent,
  dailyPace,
  savingsRatePercent,
  isDark,
  replayKey = 0,
  onPressAccounts,
  onPressSpent,
  onPressIncome,
  onPressGoal,
  onPressRefresh,
}) => {
  const [cardWidth, setCardWidth] = useState(358);
  const [cardHeight, setCardHeight] = useState(292);
  const [isSpinning, setIsSpinning] = useState(false);

  const spinAnim = useRef(new Animated.Value(0)).current;
  const spinLoopRef = useRef<Animated.CompositeAnimation | null>(null);
  const entrance = useRef(new Animated.Value(isJestEnv() ? 1 : 0)).current;
  const lastReplayRef = useRef(replayKey);

  useEffect(() => {
    if (isJestEnv()) {
      entrance.setValue(1);
      return;
    }
    const isReplay = replayKey !== lastReplayRef.current;
    lastReplayRef.current = replayKey;
    if (isReplay) {
      entrance.setValue(0.88);
    }
    Animated.timing(entrance, {
      toValue: 1,
      duration: isReplay ? 180 : 280,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [replayKey, entrance]);

  useEffect(() => {
    return () => {
      spinLoopRef.current?.stop();
    };
  }, []);

  const handleCardLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    const h = Math.round(e.nativeEvent.layout.height);
    if (w > 0 && Math.abs(w - cardWidth) > 2) setCardWidth(w);
    if (h > 0 && Math.abs(h - cardHeight) > 2) setCardHeight(h);
  };

  const handleReloadPress = async () => {
    if (isSpinning || !onPressRefresh) return;
    setIsSpinning(true);

    if (!isJestEnv()) {
      spinAnim.setValue(0);
      spinLoopRef.current = Animated.loop(
        Animated.timing(spinAnim, {
          toValue: 1,
          duration: 600,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
      );
      spinLoopRef.current.start();
    }

    const minDelay = isJestEnv()
      ? Promise.resolve()
      : new Promise<void>((resolve) => setTimeout(resolve, 450));

    try {
      await Promise.allSettled([Promise.resolve(onPressRefresh()), minDelay]);
    } finally {
      spinLoopRef.current?.stop();
      spinAnim.setValue(0);
      setIsSpinning(false);
    }
  };

  const spinRotate = spinAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '-360deg'],
  });

  const entranceTranslateY = entrance.interpolate({
    inputRange: [0, 1],
    outputRange: [8, 0],
  });

  const balanceParts = useMemo(() => formatINRParts(totalBalance), [totalBalance]);
  const nowDate = new Date();
  const elapsedDays = Math.max(1, nowDate.getDate());
  const daysInMonth = new Date(nowDate.getFullYear(), nowDate.getMonth() + 1, 0).getDate();
  const daysLeft = Math.max(1, daysInMonth - elapsedDays);
  const spentPct = income > 0 ? Math.min(100, Math.round((expenses / income) * 100)) : 0;
  const resolvedDailyPace = dailyPace ?? Math.round(expenses / elapsedDays);
  const projectedMonthSpend = Math.round(resolvedDailyPace * daysInMonth);
  const resolvedAccountCount = accountCount > 0 ? accountCount : accounts.length;
  const openingBalance = totalBalance - netFlow;
  const netWorthGrowthPct =
    openingBalance > 0 ? Math.round((netFlow / openingBalance) * 1000) / 10 : null;

  // Prefer server-computed SpendGoalAnalysis (from Postgres + BigInt analyzer);
  // fall back to local calculation only if a caller passes a raw `spendGoal`.
  const effectiveGoalLimit =
    spendGoalAnalysis?.monthlyLimit ??
    (typeof spendGoal === 'number' && spendGoal > 0 ? spendGoal : null);
  const hasGoal = effectiveGoalLimit !== null && effectiveGoalLimit > 0;
  const goalRemaining = spendGoalAnalysis
    ? spendGoalAnalysis.remaining
    : hasGoal
    ? effectiveGoalLimit - expenses
    : 0;
  const goalUsedPct = spendGoalAnalysis
    ? Math.min(100, Math.round(spendGoalAnalysis.usedPercent))
    : hasGoal
    ? Math.min(100, Math.round((expenses / effectiveGoalLimit) * 100))
    : 0;
  const goalDailyCap = spendGoalAnalysis
    ? spendGoalAnalysis.dailyCap
    : hasGoal && goalRemaining > 0
    ? Math.round(goalRemaining / daysLeft)
    : 0;
  const goalStatus: 'ON_TRACK' | 'WATCH_PACE' | 'OVER_GOAL' = spendGoalAnalysis
    ? spendGoalAnalysis.status
    : goalRemaining < 0
    ? 'OVER_GOAL'
    : projectedMonthSpend > (effectiveGoalLimit ?? 0)
    ? 'WATCH_PACE'
    : 'ON_TRACK';
  const effectiveProjectedSpend = spendGoalAnalysis
    ? spendGoalAnalysis.projectedMonthSpend
    : projectedMonthSpend;
  const effectiveDailyPace = spendGoalAnalysis
    ? spendGoalAnalysis.dailyPace
    : resolvedDailyPace;
  const goalToneColor = !hasGoal
    ? isDark
      ? '#F9AB55'
      : '#FBBF24'
    : goalStatus === 'OVER_GOAL'
    ? '#FB7185'
    : goalStatus === 'WATCH_PACE' || goalUsedPct >= 75
    ? '#FBBF24'
    : '#34D399';

  const sparkWidth = Math.max(cardWidth - 36, 200);
  const sparkHeight = 58;
  const sparkline = useMemo(
    () => buildMonthSpendPaths(monthSpendTrend, recentTransactions, sparkWidth, sparkHeight),
    [monthSpendTrend, recentTransactions, sparkWidth],
  );
  const spendRangeLabel = `1–${elapsedDays} ${monthLabel}`;

  // Compact, real status badge below the total balance (powered by server goal analysis)
  const statusBadge = useMemo(() => {
    if (hasGoal) {
      if (goalStatus === 'OVER_GOAL') {
        return {
          label: `Over by ₹${formatCompactINR(Math.abs(goalRemaining)).replace('₹', '')}`,
          icon: 'ArrowDownLeft' as const,
          color: '#FDA4AF',
          bg: 'rgba(244, 63, 94, 0.22)',
          border: 'rgba(253, 164, 175, 0.34)',
        };
      }
      if (goalStatus === 'WATCH_PACE') {
        return {
          label: 'Watch pace',
          icon: 'CircleAlert' as const,
          color: '#FDE68A',
          bg: 'rgba(245, 158, 11, 0.22)',
          border: 'rgba(253, 230, 138, 0.32)',
        };
      }
      return {
        label: 'On track',
        icon: 'CheckCircle2' as const,
        color: '#6EE7B7',
        bg: 'rgba(16, 185, 129, 0.2)',
        border: 'rgba(110, 231, 183, 0.3)',
      };
    }

    if (income > 0 && netFlow >= 0) {
      return {
        label:
          netWorthGrowthPct !== null && netWorthGrowthPct > 0
            ? `+${netWorthGrowthPct}% this month`
            : 'Positive flow',
        icon: 'ArrowUpRight' as const,
        color: '#6EE7B7',
        bg: 'rgba(16, 185, 129, 0.2)',
        border: 'rgba(110, 231, 183, 0.3)',
      };
    }
    if (netFlow < 0) {
      return {
        label:
          netWorthGrowthPct !== null && netWorthGrowthPct < 0
            ? `${netWorthGrowthPct}% this month`
            : 'Negative flow',
        icon: 'ArrowDownLeft' as const,
        color: '#FDA4AF',
        bg: 'rgba(244, 63, 94, 0.22)',
        border: 'rgba(253, 164, 175, 0.32)',
      };
    }
    if (expenses > 0) {
      return {
        label: `${formatCompactINR(effectiveDailyPace)}/day pace`,
        icon: 'BarChart3' as const,
        color: '#FDE68A',
        bg: 'rgba(245, 158, 11, 0.2)',
        border: 'rgba(253, 230, 138, 0.28)',
      };
    }
    return {
      label: `${daysLeft}d left in ${monthLabel}`,
      icon: 'Calendar' as const,
      color: 'rgba(255, 255, 255, 0.9)',
      bg: 'rgba(255, 255, 255, 0.12)',
      border: 'rgba(255, 255, 255, 0.2)',
    };
  }, [
    hasGoal,
    goalStatus,
    goalRemaining,
    income,
    netFlow,
    netWorthGrowthPct,
    expenses,
    effectiveDailyPace,
    daysLeft,
    monthLabel,
  ]);

  const sparkDot =
    (hasGoal && goalRemaining < 0) || netFlow < 0
      ? '#FB7185'
      : isDark
      ? '#F9AB55'
      : '#6EE7B7';

  return (
    <Animated.View
      style={[
        styles.wrapper,
        {
          opacity: entrance,
          transform: [{ translateY: entranceTranslateY }],
        },
      ]}
    >
      {/* ================================================================ */}
      {/* 1. UNIFIED HERO OVERVIEW CARD (Gradient + Flow Graph + Goals)    */}
      {/* ================================================================ */}
      <View
        onLayout={handleCardLayout}
        style={[
          styles.heroCard,
          isDark ? styles.heroCardDark : styles.heroCardLight,
        ]}
      >
        <Svg
          width={cardWidth}
          height={cardHeight}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        >
          <Defs>
            <LinearGradient id="heroBaseGrad" x1="0" y1="0" x2="0.2" y2="1">
              <Stop offset="0" stopColor={isDark ? '#000000' : '#031D44'} />
              <Stop offset="0.55" stopColor={isDark ? '#070709' : '#06356A'} />
              <Stop offset="1" stopColor={isDark ? '#0D0A07' : '#084887'} />
            </LinearGradient>
            <RadialGradient id="heroGlow" cx="86%" cy="12%" r="60%">
              <Stop
                offset="0"
                stopColor={isDark ? '#F58A07' : '#38BDF8'}
                stopOpacity={isDark ? '0.12' : '0.2'}
              />
              <Stop offset="1" stopColor="#000000" stopOpacity="0" />
            </RadialGradient>
            <RadialGradient id="heroAmberGlow" cx="10%" cy="95%" r="52%">
              <Stop
                offset="0"
                stopColor="#F58A07"
                stopOpacity={isDark ? '0.07' : '0.22'}
              />
              <Stop offset="1" stopColor="#000000" stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Rect x="0" y="0" width={cardWidth} height={cardHeight} fill="url(#heroBaseGrad)" />
          <Rect x="0" y="0" width={cardWidth} height={cardHeight} fill="url(#heroGlow)" />
          <Rect x="0" y="0" width={cardWidth} height={cardHeight} fill="url(#heroAmberGlow)" />
        </Svg>

        {/* Top Bar: Label | Refresh + Accounts Pill */}
        <View style={styles.topRow}>
          <Text style={styles.eyebrow}>TOTAL BALANCE</Text>

          <View style={styles.topActions}>
            {onPressRefresh && (
              <TouchableOpacity
                style={styles.refreshIconBtn}
                delayPressIn={0}
                activeOpacity={0.7}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 6 }}
                onPress={handleReloadPress}
                disabled={isSpinning}
                accessibilityRole="button"
                accessibilityLabel="Refresh financial summary"
              >
                <Animated.View style={{ transform: [{ rotate: spinRotate }] }}>
                  <AppIcon
                    name="RotateCcw"
                    size={14}
                    color="rgba(255, 255, 255, 0.85)"
                  />
                </Animated.View>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={styles.accountsPill}
              delayPressIn={0}
              activeOpacity={0.75}
              hitSlop={{ top: 8, bottom: 8, left: 4, right: 8 }}
              onPress={onPressAccounts}
              disabled={isSpinning}
              accessibilityRole="button"
              accessibilityLabel="Manage accounts"
            >
              {isSpinning ? (
                <SkeletonBox width={64} height={12} borderRadius={6} tone="onDark" />
              ) : (
                <>
                  <Text style={styles.accountsPillText}>
                    {resolvedAccountCount > 0
                      ? `${resolvedAccountCount} ${resolvedAccountCount === 1 ? 'Account' : 'Accounts'}`
                      : 'Add Account'}
                  </Text>
                  <AppIcon
                    name="ChevronRight"
                    size={13}
                    color="rgba(255, 255, 255, 0.88)"
                  />
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>

        {/* Hero Balance Readout with Faded Decimals + Compact Status Badge */}
        <View style={styles.balanceBlock}>
          {isSpinning ? (
            <>
              <View style={styles.skeletonBalanceRow}>
                <SkeletonBox width={182} height={38} borderRadius={10} tone="onDark" />
                <SkeletonBox width={46} height={26} borderRadius={8} tone="onDark" />
              </View>
              <SkeletonBox
                width={118}
                height={22}
                borderRadius={11}
                tone="onDark"
                style={{ marginTop: 8 }}
              />
            </>
          ) : (
            <>
              <Text
                style={styles.heroAmount}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {balanceParts.sign}₹{balanceParts.whole}
                <Text style={styles.heroDecimals}>.{balanceParts.fraction}</Text>
              </Text>

              <View
                style={[
                  styles.statusBadge,
                  {
                    backgroundColor: statusBadge.bg,
                    borderColor: statusBadge.border,
                  },
                ]}
              >
                <AppIcon
                  name={statusBadge.icon}
                  size={11}
                  color={statusBadge.color}
                  strokeWidth={2.2}
                />
                <Text
                  style={[styles.statusBadgeText, { color: statusBadge.color }]}
                  numberOfLines={1}
                >
                  {statusBadge.label}
                </Text>
              </View>
            </>
          )}
        </View>

        {/* Current Month Flowing Spend Graph + Interactive Goal Strip */}
        <View style={styles.sparkSection}>
          {isSpinning ? (
            <>
              <View style={styles.sparkHeaderRow}>
                <SkeletonBox width={74} height={10} borderRadius={5} tone="onDark" />
                <SkeletonBox width={92} height={10} borderRadius={5} tone="onDark" />
              </View>
              <SkeletonBox width="100%" height={sparkHeight} borderRadius={14} tone="onDark" />
              <View style={styles.goalStripSkeleton}>
                <SkeletonBox width={82} height={13} borderRadius={6} tone="onDark" />
                <SkeletonBox width={128} height={24} borderRadius={12} tone="onDark" />
              </View>
            </>
          ) : (
            <>
              <View style={styles.sparkHeaderRow}>
                <Text style={styles.sparkTitle}>{monthLabel.toUpperCase()} SPEND</Text>
                <Text style={styles.sparkRange}>
                  {sparkline.hasData
                    ? `${spendRangeLabel} · Peak ₹${formatINR(sparkline.peakAmount)}`
                    : spendRangeLabel}
                </Text>
              </View>

              <Svg width={sparkWidth} height={sparkHeight}>
                <Defs>
                  <LinearGradient id="sparkLineGrad" x1="0" y1="0" x2="1" y2="0">
                    <Stop
                      offset="0"
                      stopColor={
                        netFlow < 0 ? '#FB7185' : isDark ? '#F58A07' : '#60A5FA'
                      }
                    />
                    <Stop
                      offset="0.55"
                      stopColor={
                        netFlow < 0 ? '#FDA4AF' : isDark ? '#F9AB55' : '#F9AB55'
                      }
                    />
                    <Stop
                      offset="1"
                      stopColor={
                        netFlow < 0 ? '#FECDD3' : isDark ? '#FDE68A' : '#6EE7B7'
                      }
                    />
                  </LinearGradient>
                  <LinearGradient id="sparkAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <Stop
                      offset="0"
                      stopColor={
                        netFlow < 0 ? '#FB7185' : isDark ? '#F58A07' : '#60A5FA'
                      }
                      stopOpacity={sparkline.hasData ? '0.28' : '0.07'}
                    />
                    <Stop
                      offset="1"
                      stopColor={
                        netFlow < 0 ? '#FB7185' : isDark ? '#F58A07' : '#084887'
                      }
                      stopOpacity="0"
                    />
                  </LinearGradient>
                </Defs>
                <Path
                  d={`M 5 ${sparkline.baselineY} L ${sparkWidth - 5} ${sparkline.baselineY}`}
                  stroke="rgba(255, 255, 255, 0.14)"
                  strokeWidth={1}
                  strokeDasharray="3 4"
                />
                <Path d={sparkline.areaPath} fill="url(#sparkAreaGrad)" />
                <Path
                  d={sparkline.linePath}
                  fill="none"
                  stroke="url(#sparkLineGrad)"
                  strokeWidth={sparkline.hasData ? 2.5 : 1.4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={sparkline.hasData ? 1 : 0.4}
                />
                {sparkline.hasData && sparkline.showPeakDot && (
                  <Circle
                    cx={sparkline.peakX}
                    cy={sparkline.peakY}
                    r={2.8}
                    fill="#E0E7FF"
                    opacity={0.85}
                  />
                )}
                {sparkline.hasData && (
                  <>
                    <Circle
                      cx={sparkline.endX}
                      cy={sparkline.endY}
                      r={6.5}
                      fill={sparkDot}
                      opacity={0.28}
                    />
                    <Circle cx={sparkline.endX} cy={sparkline.endY} r={3.4} fill={sparkDot} />
                  </>
                )}
              </Svg>

              {/* Interactive Goals Strip (replaces "Safe ₹X/d") */}
              <View style={styles.goalStripRow}>
                <View style={styles.quickMetricChip}>
                  <Text style={styles.quickMetricLabel}>Today </Text>
                  <Text style={styles.quickMetricVal}>₹{formatINR(todaySpent)}</Text>
                </View>

                <TouchableOpacity
                  delayPressIn={0}
                  activeOpacity={0.78}
                  onPress={onPressGoal}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 6 }}
                  accessibilityRole="button"
                  accessibilityLabel={
                    hasGoal && effectiveGoalLimit
                      ? `Monthly spend goal ${formatCompactINR(effectiveGoalLimit)}, tap to edit`
                      : 'Set monthly spend goal'
                  }
                  style={[
                    styles.goalPillBtn,
                    hasGoal && {
                      borderColor: `${goalToneColor}55`,
                      backgroundColor: 'rgba(255, 255, 255, 0.1)',
                    },
                  ]}
                >
                  <AppIcon name="Flag" size={11} color={goalToneColor} />
                  <Text style={styles.goalPillText} numberOfLines={1}>
                    {hasGoal && effectiveGoalLimit
                      ? `Goal ${formatCompactINR(effectiveGoalLimit)}`
                      : 'Set spend goal'}
                  </Text>
                  <AppIcon name="ChevronRight" size={11} color="rgba(255,255,255,0.68)" />
                </TouchableOpacity>
              </View>

              {hasGoal && (
                <TouchableOpacity
                  delayPressIn={0}
                  activeOpacity={0.85}
                  onPress={onPressGoal}
                  style={styles.goalBarTrack}
                  accessibilityRole="button"
                  accessibilityLabel="Edit monthly spend goal"
                >
                  <View
                    style={[
                      styles.goalBarFill,
                      {
                        width: `${goalUsedPct}%`,
                        backgroundColor: goalToneColor,
                      },
                    ]}
                  />
                </TouchableOpacity>
              )}
            </>
          )}
        </View>

        {/* Clean 3-Column Meaningful Cashflow Footer (no duplicate sub-cards!) */}
        <View style={styles.heroFooterDivider} />
        <View style={styles.heroStatsRow}>
          {isSpinning ? (
            [0, 1, 2].map((i) => (
              <React.Fragment key={i}>
                {i > 0 && <View style={styles.heroStatDivider} />}
                <View style={styles.heroStatItem}>
                  <SkeletonBox width={58} height={10} borderRadius={5} tone="onDark" />
                  <SkeletonBox
                    width={54}
                    height={14}
                    borderRadius={5}
                    tone="onDark"
                    style={{ marginTop: 6 }}
                  />
                </View>
              </React.Fragment>
            ))
          ) : (
            <>
              <View style={styles.heroStatItem}>
                <View style={styles.heroStatLabelRow}>
                  <View
                    style={[
                      styles.heroStatDot,
                      { backgroundColor: netFlow < 0 ? '#FB7185' : '#34D399' },
                    ]}
                  />
                  <Text style={styles.heroStatLabel}>
                    {netFlow < 0 ? 'Over by' : 'Net Saved'}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.heroStatValue,
                    netFlow < 0 && { color: '#FDA4AF' },
                  ]}
                  numberOfLines={1}
                >
                  ₹{formatINR(Math.abs(netFlow))}
                </Text>
              </View>

              <View style={styles.heroStatDivider} />

              {hasGoal ? (
                <>
                  <View style={styles.heroStatItem}>
                    <View style={styles.heroStatLabelRow}>
                      <View
                        style={[
                          styles.heroStatDot,
                          { backgroundColor: goalToneColor },
                        ]}
                      />
                      <Text style={styles.heroStatLabel}>
                        {goalRemaining < 0 ? 'Exceeded' : 'Goal Left'}
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.heroStatValue,
                        goalRemaining < 0 && { color: '#FDA4AF' },
                      ]}
                      numberOfLines={1}
                    >
                      ₹{formatINR(Math.abs(goalRemaining))}
                    </Text>
                  </View>

                  <View style={styles.heroStatDivider} />

                  <View style={styles.heroStatItem}>
                    <View style={styles.heroStatLabelRow}>
                      <View
                        style={[
                          styles.heroStatDot,
                          { backgroundColor: '#F58A07' },
                        ]}
                      />
                      <Text style={styles.heroStatLabel}>Daily Cap</Text>
                    </View>
                    <Text style={styles.heroStatValue} numberOfLines={1}>
                      {goalRemaining > 0 ? `₹${formatINR(goalDailyCap)}/d` : '₹0/d'}
                    </Text>
                  </View>
                </>
              ) : (
                <>
                  <View style={styles.heroStatItem}>
                    <View style={styles.heroStatLabelRow}>
                      <View
                        style={[
                          styles.heroStatDot,
                          { backgroundColor: '#FBBF24' },
                        ]}
                      />
                      <Text style={styles.heroStatLabel}>Daily Avg</Text>
                    </View>
                    <Text style={styles.heroStatValue} numberOfLines={1}>
                      ₹{formatINR(effectiveDailyPace)}/d
                    </Text>
                  </View>

                  <View style={styles.heroStatDivider} />

                  <View style={styles.heroStatItem}>
                    <View style={styles.heroStatLabelRow}>
                      <View
                        style={[
                          styles.heroStatDot,
                          { backgroundColor: isDark ? '#F58A07' : '#38BDF8' },
                        ]}
                      />
                      <Text style={styles.heroStatLabel}>Est. Month</Text>
                    </View>
                    <Text style={styles.heroStatValue} numberOfLines={1}>
                      ₹{formatINR(effectiveProjectedSpend)}
                    </Text>
                  </View>
                </>
              )}
            </>
          )}
        </View>
      </View>

      {/* ================================================================ */}
      {/* 2. COMPACT SIDE-BY-SIDE CASHFLOW TILES (Spent & Income)           */}
      {/* ================================================================ */}
      <View style={styles.bentoRow}>
        {/* Left: Monthly Spent */}
        <TouchableOpacity
          delayPressIn={0}
          activeOpacity={0.78}
          onPress={onPressSpent}
          style={[
            styles.bentoCard,
            isDark ? styles.bentoSpentDark : styles.bentoSpentLight,
          ]}
          accessibilityRole="button"
          accessibilityLabel="View spending insights"
        >
          <View style={styles.bentoHeader}>
            <View style={styles.bentoLabelRow}>
              <View
                style={[
                  styles.bentoDot,
                  { backgroundColor: isDark ? '#F58A07' : '#084887' },
                ]}
              />
              <Text
                style={[
                  styles.bentoLabel,
                  { color: isDark ? '#F9AB55' : '#031D44' },
                ]}
                numberOfLines={1}
              >
                {monthLabel} Spent
              </Text>
            </View>
            <View
              style={[
                styles.bentoIconWrap,
                {
                  backgroundColor: isDark
                    ? 'rgba(245, 138, 7, 0.16)'
                    : 'rgba(8, 72, 135, 0.1)',
                },
              ]}
            >
              <AppIcon
                name="ArrowUpRight"
                size={14}
                color={isDark ? '#F9AB55' : '#084887'}
              />
            </View>
          </View>

          <Text
            style={[
              styles.bentoValue,
              { color: isDark ? '#FFFFFF' : '#031D44' },
            ]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            ₹{formatINR(expenses)}
          </Text>

              <View style={styles.bentoFooter}>
                {income > 0 && (
                  <View
                    style={[
                      styles.miniTrack,
                      {
                        backgroundColor: isDark
                          ? 'rgba(255, 255, 255, 0.12)'
                          : 'rgba(8, 72, 135, 0.12)',
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.miniFill,
                        {
                          width: `${spentPct}%`,
                          backgroundColor:
                            spentPct > 90
                              ? '#F43F5E'
                              : isDark
                              ? '#F58A07'
                              : '#084887',
                        },
                      ]}
                    />
                  </View>
                )}
                <Text
                  style={[
                    styles.bentoMeta,
                    { color: isDark ? 'rgba(249, 171, 85, 0.8)' : '#084887' },
                  ]}
                  numberOfLines={1}
                >
                  {income > 0 ? `${spentPct}% of income` : `₹${formatINR(resolvedDailyPace)}/day avg`}
                </Text>
              </View>
        </TouchableOpacity>

        {/* Right: Monthly Income */}
        <TouchableOpacity
          delayPressIn={0}
          activeOpacity={0.78}
          onPress={onPressIncome}
          style={[
            styles.bentoCard,
            isDark ? styles.bentoIncomeDark : styles.bentoIncomeLight,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Add income"
        >
          <View style={styles.bentoHeader}>
            <View style={styles.bentoLabelRow}>
              <View style={[styles.bentoDot, { backgroundColor: '#10B981' }]} />
              <Text
                style={[
                  styles.bentoLabel,
                  { color: isDark ? '#A7F3D0' : '#065F46' },
                ]}
                numberOfLines={1}
              >
                {monthLabel} Income
              </Text>
            </View>
            <View
              style={[
                styles.bentoIconWrap,
                {
                  backgroundColor: isDark
                    ? 'rgba(52, 211, 153, 0.18)'
                    : 'rgba(5, 150, 105, 0.12)',
                },
              ]}
            >
              <AppIcon
                name="ArrowDownLeft"
                size={14}
                color={isDark ? '#6EE7B7' : '#059669'}
              />
            </View>
          </View>

          <Text
            style={[
              styles.bentoValue,
              { color: isDark ? '#FFFFFF' : '#064E3B' },
            ]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            ₹{formatINR(income)}
          </Text>

              <View style={styles.bentoFooter}>
                {income > 0 && (
                  <View
                    style={[
                      styles.miniTrack,
                      {
                        backgroundColor: isDark
                          ? 'rgba(255, 255, 255, 0.12)'
                          : 'rgba(5, 150, 105, 0.14)',
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.miniFill,
                        {
                          width: `${Math.max(0, Math.min(100, savingsRatePercent))}%`,
                          backgroundColor: '#10B981',
                        },
                      ]}
                    />
                  </View>
                )}
                <Text
                  style={[
                    styles.bentoMeta,
                    { color: isDark ? 'rgba(167, 243, 208, 0.72)' : '#059669' },
                  ]}
                  numberOfLines={1}
                >
                  {income > 0
                    ? `${Math.max(0, savingsRatePercent)}% saved`
                    : 'Tap to add income'}
                </Text>
              </View>
        </TouchableOpacity>
      </View>
    </Animated.View>
  );
};

export const BalanceOverviewCard = React.memo(BalanceOverviewCardComponent);

/**
 * Pixel-matched skeleton for BalanceOverviewCard (gradient hero + flow graph
 * + goal strip + 3-column meaningful footer + 2 compact cashflow tiles).
 */
export const BalanceOverviewCardSkeleton: React.FC<{
  isDark: boolean;
  accountCount?: number;
}> = ({ isDark }) => {
  const [cardWidth, setCardWidth] = useState(358);
  const [cardHeight, setCardHeight] = useState(292);

  return (
    <View style={styles.wrapper}>
      <View
        onLayout={(e) => {
          const w = Math.round(e.nativeEvent.layout.width);
          const h = Math.round(e.nativeEvent.layout.height);
          if (w > 0 && Math.abs(w - cardWidth) > 2) setCardWidth(w);
          if (h > 0 && Math.abs(h - cardHeight) > 2) setCardHeight(h);
        }}
        style={[
          styles.heroCard,
          isDark ? styles.heroCardDark : styles.heroCardLight,
        ]}
      >
        <Svg
          width={cardWidth}
          height={cardHeight}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        >
          <Defs>
            <LinearGradient id="heroSkelGrad" x1="0" y1="0" x2="0.2" y2="1">
              <Stop offset="0" stopColor={isDark ? '#000000' : '#031D44'} />
              <Stop offset="0.55" stopColor={isDark ? '#070709' : '#06356A'} />
              <Stop offset="1" stopColor={isDark ? '#0D0A07' : '#084887'} />
            </LinearGradient>
            <RadialGradient id="heroSkelGlow" cx="86%" cy="12%" r="60%">
              <Stop
                offset="0"
                stopColor={isDark ? '#F58A07' : '#38BDF8'}
                stopOpacity={isDark ? '0.1' : '0.18'}
              />
              <Stop offset="1" stopColor="#000000" stopOpacity="0" />
            </RadialGradient>
            <RadialGradient id="heroSkelAmber" cx="10%" cy="95%" r="52%">
              <Stop
                offset="0"
                stopColor="#F58A07"
                stopOpacity={isDark ? '0.06' : '0.2'}
              />
              <Stop offset="1" stopColor="#000000" stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Rect x="0" y="0" width={cardWidth} height={cardHeight} fill="url(#heroSkelGrad)" />
          <Rect x="0" y="0" width={cardWidth} height={cardHeight} fill="url(#heroSkelGlow)" />
          <Rect x="0" y="0" width={cardWidth} height={cardHeight} fill="url(#heroSkelAmber)" />
        </Svg>

        {/* Top Bar */}
        <View style={styles.topRow}>
          <SkeletonBox width={96} height={11} borderRadius={5} tone="onDark" />
          <View style={styles.topActions}>
            <SkeletonBox width={30} height={30} borderRadius={15} tone="onDark" />
            <SkeletonBox width={92} height={30} borderRadius={15} tone="onDark" />
          </View>
        </View>

        {/* Hero Balance + Decimals + Compact Status Badge */}
        <View style={styles.balanceBlock}>
          <View style={styles.skeletonBalanceRow}>
            <SkeletonBox width={182} height={38} borderRadius={10} tone="onDark" />
            <SkeletonBox width={46} height={26} borderRadius={8} tone="onDark" />
          </View>
          <SkeletonBox
            width={118}
            height={22}
            borderRadius={11}
            tone="onDark"
            style={{ marginTop: 8 }}
          />
        </View>

        {/* Flow Graph + Goal Strip */}
        <View style={styles.sparkSection}>
          <View style={styles.sparkHeaderRow}>
            <SkeletonBox width={74} height={10} borderRadius={5} tone="onDark" />
            <SkeletonBox width={92} height={10} borderRadius={5} tone="onDark" />
          </View>
          <SkeletonBox width="100%" height={58} borderRadius={14} tone="onDark" />
          <View style={styles.goalStripSkeleton}>
            <SkeletonBox width={82} height={13} borderRadius={6} tone="onDark" />
            <SkeletonBox width={128} height={24} borderRadius={12} tone="onDark" />
          </View>
        </View>

        {/* 3-Column Meaningful Data Footer */}
        <View style={styles.heroFooterDivider} />
        <View style={styles.heroStatsRow}>
          {[0, 1, 2].map((i) => (
            <React.Fragment key={i}>
              {i > 0 && <View style={styles.heroStatDivider} />}
              <View style={styles.heroStatItem}>
                <SkeletonBox width={58} height={10} borderRadius={5} tone="onDark" />
                <SkeletonBox
                  width={54}
                  height={14}
                  borderRadius={5}
                  tone="onDark"
                  style={{ marginTop: 6 }}
                />
              </View>
            </React.Fragment>
          ))}
        </View>
      </View>

      {/* 2 Compact Side-by-Side Cashflow Tiles */}
      <View style={styles.bentoRow}>
        <View
          style={[
            styles.bentoCard,
            isDark ? styles.bentoSpentDark : styles.bentoSpentLight,
          ]}
        >
          <View style={styles.bentoHeader}>
            <View style={styles.bentoLabelRow}>
              <View
                style={[
                  styles.bentoDot,
                  { backgroundColor: isDark ? '#F58A07' : '#084887', opacity: 0.45 },
                ]}
              />
              <SkeletonBox width={64} height={11} borderRadius={5} />
            </View>
            <SkeletonBox width={26} height={26} borderRadius={9} />
          </View>
          <SkeletonBox width={96} height={24} borderRadius={8} />
          <View style={styles.bentoFooter}>
            <SkeletonBox width="100%" height={4} borderRadius={2} />
            <SkeletonBox width={76} height={11} borderRadius={5} />
          </View>
        </View>

        <View
          style={[
            styles.bentoCard,
            isDark ? styles.bentoIncomeDark : styles.bentoIncomeLight,
          ]}
        >
          <View style={styles.bentoHeader}>
            <View style={styles.bentoLabelRow}>
              <View style={[styles.bentoDot, { backgroundColor: '#10B981', opacity: 0.45 }]} />
              <SkeletonBox width={68} height={11} borderRadius={5} />
            </View>
            <SkeletonBox width={26} height={26} borderRadius={9} />
          </View>
          <SkeletonBox width={96} height={24} borderRadius={8} />
          <View style={styles.bentoFooter}>
            <SkeletonBox width="100%" height={4} borderRadius={2} />
            <SkeletonBox width={70} height={11} borderRadius={5} />
          </View>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    marginBottom: 14,
    gap: 10,
  },
  heroCard: {
    borderRadius: 28,
    paddingTop: 18,
    paddingBottom: 16,
    paddingHorizontal: 18,
    overflow: 'hidden',
    position: 'relative',
    borderWidth: 1,
  },
  heroCardLight: {
    backgroundColor: '#031D44',
    borderColor: 'rgba(255, 255, 255, 0.16)',
    shadowColor: '#031D44',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.24,
    shadowRadius: 22,
    elevation: 8,
  },
  heroCardDark: {
    backgroundColor: '#000000',
    borderColor: 'rgba(255, 255, 255, 0.12)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.35,
    shadowRadius: 18,
    elevation: 6,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    zIndex: 2,
  },
  eyebrow: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 1.5,
    color: 'rgba(255, 255, 255, 0.68)',
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  refreshIconBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
  },
  accountsPillText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  balanceBlock: {
    marginTop: 14,
    marginBottom: 4,
    alignItems: 'flex-start',
    zIndex: 2,
  },
  skeletonBalanceRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
  },
  heroAmount: {
    fontSize: 38,
    fontWeight: '800',
    letterSpacing: -1.1,
    color: '#FFFFFF',
    fontVariant: ['tabular-nums'],
  },
  heroDecimals: {
    fontSize: 28,
    fontWeight: '600',
    color: 'rgba(255, 255, 255, 0.5)',
    letterSpacing: -0.6,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    marginTop: 7,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusBadgeText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '700',
    includeFontPadding: false,
    fontVariant: ['tabular-nums'],
  },
  sparkSection: {
    marginTop: 10,
    zIndex: 2,
  },
  sparkHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
    paddingHorizontal: 2,
  },
  sparkTitle: {
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 1.2,
    color: 'rgba(255, 255, 255, 0.6)',
  },
  sparkRange: {
    fontSize: 10.5,
    fontWeight: '600',
    color: 'rgba(255, 255, 255, 0.54)',
    fontVariant: ['tabular-nums'],
  },
  goalStripRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  goalStripSkeleton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  quickMetricChip: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  quickMetricLabel: {
    fontSize: 11.5,
    fontWeight: '500',
    color: 'rgba(255, 255, 255, 0.64)',
  },
  quickMetricVal: {
    fontSize: 12,
    fontWeight: '700',
    color: 'rgba(255, 255, 255, 0.96)',
    fontVariant: ['tabular-nums'],
  },
  goalPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4.5,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.09)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  goalPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
    fontVariant: ['tabular-nums'],
  },
  goalBarTrack: {
    width: '100%',
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    overflow: 'hidden',
    marginTop: 8,
  },
  goalBarFill: {
    height: '100%',
    borderRadius: 2,
  },
  heroFooterDivider: {
    width: '100%',
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.13)',
    marginTop: 14,
    marginBottom: 12,
    zIndex: 2,
  },
  heroStatsRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 2,
  },
  heroStatItem: {
    flex: 1,
    alignItems: 'center',
  },
  heroStatDivider: {
    width: 1,
    height: 26,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  heroStatLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 3,
  },
  heroStatDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  heroStatLabel: {
    fontSize: 10.5,
    fontWeight: '600',
    color: 'rgba(255, 255, 255, 0.64)',
  },
  heroStatValue: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#FFFFFF',
    fontVariant: ['tabular-nums'],
  },
  bentoRow: {
    flexDirection: 'row',
    gap: 10,
  },
  bentoCard: {
    flex: 1,
    borderRadius: 22,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderWidth: 1,
    justifyContent: 'space-between',
    gap: 8,
  },
  bentoSpentLight: {
    backgroundColor: '#EDF3FA',
    borderColor: '#CFE0F2',
  },
  bentoSpentDark: {
    backgroundColor: '#000000',
    borderColor: 'rgba(245, 138, 7, 0.28)',
  },
  bentoIncomeLight: {
    backgroundColor: '#E9F8F1',
    borderColor: '#C5EAD9',
  },
  bentoIncomeDark: {
    backgroundColor: '#000000',
    borderColor: 'rgba(52, 211, 153, 0.28)',
  },
  bentoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  bentoLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    marginRight: 4,
  },
  bentoDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  bentoLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    flexShrink: 1,
  },
  bentoIconWrap: {
    width: 26,
    height: 26,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bentoValue: {
    fontSize: 21,
    fontWeight: '800',
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
  },
  bentoFooter: {
    gap: 5,
  },
  miniTrack: {
    width: '100%',
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  miniFill: {
    height: '100%',
    borderRadius: 2,
  },
  bentoMeta: {
    fontSize: 11,
    fontWeight: '600',
  },
});
