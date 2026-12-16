import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { AppIcon } from '../icons/AppIcon';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const isJestEnv = () =>
  (globalThis as { process?: { env?: { NODE_ENV?: string } } }).process?.env
    ?.NODE_ENV === 'test';

function formatINR(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(Math.abs(amount)) : 0;
  return safe.toLocaleString('en-IN');
}

function useAnimatedCounter(
  target: number,
  duration = 850,
  replayKey = 0,
): number {
  const [display, setDisplay] = useState(() => (isJestEnv() ? target : 0));
  const prevRef = useRef(isJestEnv() ? target : 0);
  const lastReplayRef = useRef(replayKey);

  useEffect(() => {
    if (isJestEnv()) {
      setDisplay(target);
      prevRef.current = target;
      return;
    }

    const isReplay = replayKey !== lastReplayRef.current;
    lastReplayRef.current = replayKey;

    const from = isReplay ? 0 : prevRef.current;
    const delta = target - from;
    if (!isReplay && Math.abs(delta) < 0.5) {
      setDisplay(target);
      prevRef.current = target;
      return;
    }

    const startTime = Date.now();
    let frameId = 0;

    const tick = () => {
      const elapsed = Date.now() - startTime;
      const progress = Math.min(elapsed / duration, 1);
      // Smooth cubic ease-out roll-up
      const eased = 1 - Math.pow(1 - progress, 3);
      const nextVal = from + delta * eased;
      setDisplay(nextVal);

      if (progress < 1) {
        frameId = requestAnimationFrame(tick);
      } else {
        setDisplay(target);
        prevRef.current = target;
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frameId);
    };
  }, [target, duration, replayKey]);

  return display;
}

interface BalanceOverviewCardProps {
  totalBalance: number;
  accountCount: number;
  monthLabel: string;
  income: number;
  expenses: number;
  netFlow: number;
  todaySpent: number;
  savingsRatePercent: number;
  isDark: boolean;
  /** Incremented on each tab visit to replay rolling numbers & ring sweep. */
  replayKey?: number;
  onPressAccounts?: () => void;
  onPressSpent?: () => void;
  onPressIncome?: () => void;
  onPressRefresh?: () => Promise<void> | void;
}

export const BalanceOverviewCard: React.FC<BalanceOverviewCardProps> = ({
  totalBalance,
  accountCount,
  monthLabel,
  income,
  expenses,
  netFlow,
  todaySpent,
  savingsRatePercent,
  isDark,
  replayKey = 0,
  onPressAccounts,
  onPressSpent,
  onPressIncome,
  onPressRefresh,
}) => {
  // Ring shows share of income remaining ("Safe to Spend"), sweeping smoothly
  const safeToSpend = Math.max(0, income - expenses);
  const ratio =
    income > 0
      ? Math.max(0, Math.min(1, safeToSpend / income))
      : expenses > 0
      ? 0.25
      : 0;

  const [refreshTick, setRefreshTick] = useState(0);
  const [isSpinning, setIsSpinning] = useState(false);
  const spinAnim = useRef(new Animated.Value(0)).current;
  const spinLoopRef = useRef<Animated.CompositeAnimation | null>(null);

  const combinedReplay = refreshTick + replayKey;
  const animatedBalance = useAnimatedCounter(totalBalance, 850, combinedReplay);
  const animatedSafe = useAnimatedCounter(income > 0 ? safeToSpend : Math.max(0, netFlow), 850, combinedReplay);
  const animatedExpenses = useAnimatedCounter(expenses, 780, combinedReplay);
  const animatedIncome = useAnimatedCounter(income, 780, combinedReplay);
  const animatedRingRatio = useAnimatedCounter(ratio, 900, combinedReplay);

  const ringProgress = useRef(new Animated.Value(isJestEnv() ? ratio : 0)).current;
  const entrance = useRef(new Animated.Value(isJestEnv() ? 1 : 0)).current;
  const bentoScaleLeft = useRef(new Animated.Value(1)).current;
  const bentoScaleRight = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (isJestEnv()) {
      ringProgress.setValue(ratio);
      entrance.setValue(1);
      return;
    }

    if (combinedReplay > 0) {
      ringProgress.setValue(0);
    }

    Animated.parallel([
      Animated.timing(entrance, {
        toValue: 1,
        duration: 420,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(ringProgress, {
        toValue: ratio,
        duration: 900,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }),
    ]).start();
  }, [ratio, combinedReplay, ringProgress, entrance]);

  useEffect(() => {
    return () => {
      spinLoopRef.current?.stop();
    };
  }, []);

  const handleReloadPress = async () => {
    if (isSpinning) return;
    setIsSpinning(true);
    setRefreshTick((t) => t + 1);

    if (!isJestEnv()) {
      spinAnim.setValue(0);
      spinLoopRef.current = Animated.loop(
        Animated.timing(spinAnim, {
          toValue: 1,
          duration: 650,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
      );
      spinLoopRef.current.start();
    }

    try {
      await Promise.resolve(onPressRefresh?.());
    } finally {
      const finish = () => {
        spinLoopRef.current?.stop();
        spinAnim.setValue(0);
        setIsSpinning(false);
      };
      if (isJestEnv()) finish();
      else setTimeout(finish, 450);
    }
  };

  const spinRotate = spinAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '-360deg'],
  });

  const RING_SIZE = 216;
  const CENTER = RING_SIZE / 2;
  const OUTER_DISC_R = 104;
  const ARC_RADIUS = 93;
  const STROKE_WIDTH = 2.6;
  const START_ANGLE_DEG = 115; // Matches the bottom-left start in the reference
  const CIRCUMFERENCE = 2 * Math.PI * ARC_RADIUS;

  const strokeDashoffset = ringProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [CIRCUMFERENCE, 0],
  });

  // Glowing endpoint dot rides cleanly at the tip of the sweeping arc
  const dotAngleRad =
    ((START_ANGLE_DEG + animatedRingRatio * 360) * Math.PI) / 180;
  const dotX = CENTER + ARC_RADIUS * Math.cos(dotAngleRad);
  const dotY = CENTER + ARC_RADIUS * Math.sin(dotAngleRad);

  const handlePressIn = (val: Animated.Value) => {
    Animated.spring(val, {
      toValue: 0.96,
      useNativeDriver: true,
      speed: 40,
      bounciness: 6,
    }).start();
  };

  const handlePressOut = (val: Animated.Value) => {
    Animated.spring(val, {
      toValue: 1,
      useNativeDriver: true,
      speed: 30,
      bounciness: 8,
    }).start();
  };

  const entranceScale = entrance.interpolate({
    inputRange: [0, 1],
    outputRange: [0.97, 1],
  });

  const ringActiveColor =
    netFlow < 0 ? '#E11D48' : isDark ? '#FFFFFF' : '#4F46E5';
  const showDot = animatedRingRatio > 0.01;
  const primaryText = isDark ? '#FFFFFF' : '#0F172A';
  const mutedText = isDark ? 'rgba(255, 255, 255, 0.65)' : '#64748B';
  const subtleDivider = isDark ? 'rgba(255, 255, 255, 0.12)' : '#E2E8F0';

  return (
    <Animated.View
      style={[
        styles.wrapper,
        {
          opacity: entrance,
          transform: [{ scale: entranceScale }],
        },
      ]}
    >
      {/* 1. Unified Hero Card: Pure OLED Black in Dark, Crisp White Glass in Light */}
      <View
        style={[
          styles.heroCard,
          isDark ? styles.heroCardDark : styles.heroCardLight,
        ]}
      >
        {/* Top Row: Net Balance + Account Count Pill */}
        <View style={styles.heroTopRow}>
          <View>
            <Text style={[styles.heroLabel, { color: mutedText }]}>NET BALANCE</Text>
            <Text
              style={[styles.heroTotalValue, { color: primaryText }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {totalBalance < 0 ? '-' : ''}₹{formatINR(animatedBalance)}
            </Text>
          </View>
          <TouchableOpacity
            style={[
              styles.accountsPill,
              isDark ? styles.accountsPillDark : styles.accountsPillLight,
            ]}
            onPress={onPressAccounts}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="Manage accounts"
          >
            <Text style={[styles.accountsPillText, { color: primaryText }]}>
              {accountCount > 0
                ? `${accountCount} ${accountCount === 1 ? 'Account' : 'Accounts'}`
                : 'Add account'}
            </Text>
            <AppIcon
              name="ChevronRight"
              size={13}
              color={isDark ? 'rgba(255, 255, 255, 0.85)' : '#475569'}
            />
          </TouchableOpacity>
        </View>

        {/* Centered Concentric Gauge with Thin Sweeping Arc + Endpoint Dot */}
        <View style={styles.ringWrap}>
          <Svg width={RING_SIZE} height={RING_SIZE}>
            {/* Outer subtle bezel ring */}
            <Circle
              cx={CENTER}
              cy={CENTER}
              r={OUTER_DISC_R}
              stroke={isDark ? 'rgba(255, 255, 255, 0.1)' : '#D8E0EE'}
              strokeWidth={1.25}
              fill={isDark ? 'rgba(255, 255, 255, 0.025)' : '#EBEEF6'}
            />
            {/* Inner recessed disc & faint track */}
            <Circle
              cx={CENTER}
              cy={CENTER}
              r={ARC_RADIUS}
              stroke={isDark ? 'rgba(255, 255, 255, 0.08)' : '#CBD5E1'}
              strokeWidth={STROKE_WIDTH}
              fill={isDark ? '#050507' : '#FFFFFF'}
            />
            {/* Thin crisp animated progress arc */}
            <AnimatedCircle
              cx={CENTER}
              cy={CENTER}
              r={ARC_RADIUS}
              stroke={ringActiveColor}
              strokeWidth={STROKE_WIDTH}
              strokeLinecap="round"
              strokeDasharray={`${CIRCUMFERENCE} ${CIRCUMFERENCE}`}
              strokeDashoffset={strokeDashoffset}
              fill="none"
              transform={`rotate(${START_ANGLE_DEG} ${CENTER} ${CENTER})`}
            />
            {/* Glowing dot at the leading edge of the arc */}
            {showDot && (
              <Circle
                cx={dotX}
                cy={dotY}
                r={4}
                fill={ringActiveColor}
              />
            )}
          </Svg>

          <View style={styles.ringCenter} pointerEvents="box-none">
            <View style={styles.ringEyebrowRow}>
              <Text style={[styles.ringEyebrow, { color: primaryText }]}>
                {netFlow < 0 ? 'Overspent' : 'Safe to Spend'}
              </Text>
            </View>
            <Text
              style={[styles.ringAmount, { color: primaryText }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {netFlow < 0 && income > 0 ? '-' : ''}₹{formatINR(animatedSafe)}
            </Text>
            <Text
              style={[
                styles.ringSub,
                { color: netFlow < 0 ? '#E11D48' : isDark ? '#5ED35E' : '#16A34A' },
              ]}
            >
              this month
            </Text>
            <TouchableOpacity
              style={[
                styles.ringPillBtn,
                isDark ? styles.ringPillBtnDark : styles.ringPillBtnLight,
              ]}
              onPress={handleReloadPress}
              activeOpacity={0.75}
              disabled={!onPressRefresh || isSpinning}
              accessibilityRole="button"
              accessibilityLabel="Refresh financial summary"
            >
              <Text
                style={[
                  styles.ringPillText,
                  { color: isDark ? 'rgba(255, 255, 255, 0.82)' : '#475569' },
                ]}
              >
                {isSpinning ? 'Refreshing...' : `Today ₹${formatINR(todaySpent)}`}
              </Text>
              <Animated.View style={{ transform: [{ rotate: spinRotate }] }}>
                <AppIcon
                  name="RotateCcw"
                  size={11}
                  color={isDark ? 'rgba(255, 255, 255, 0.85)' : '#475569'}
                />
              </Animated.View>
            </TouchableOpacity>
          </View>
        </View>

        {/* Compact 3-column useful cashflow footer (Income · Spent · Saved) */}
        <View style={[styles.heroFooterDivider, { backgroundColor: subtleDivider }]} />
        <View style={styles.heroStatsRow}>
          <View style={styles.heroStatItem}>
            <View style={styles.heroStatLabelRow}>
              <View style={[styles.heroStatDot, { backgroundColor: '#22C55E' }]} />
              <Text style={[styles.heroStatLabel, { color: mutedText }]}>
                {monthLabel} Income
              </Text>
            </View>
            <Text style={[styles.heroStatValue, { color: primaryText }]} numberOfLines={1}>
              ₹{formatINR(income)}
            </Text>
          </View>
          <View style={[styles.heroStatDivider, { backgroundColor: subtleDivider }]} />
          <View style={styles.heroStatItem}>
            <View style={styles.heroStatLabelRow}>
              <View style={[styles.heroStatDot, { backgroundColor: '#F43F5E' }]} />
              <Text style={[styles.heroStatLabel, { color: mutedText }]}>
                {monthLabel} Spent
              </Text>
            </View>
            <Text style={[styles.heroStatValue, { color: primaryText }]} numberOfLines={1}>
              ₹{formatINR(expenses)}
            </Text>
          </View>
          <View style={[styles.heroStatDivider, { backgroundColor: subtleDivider }]} />
          <View style={styles.heroStatItem}>
            <View style={styles.heroStatLabelRow}>
              <View style={[styles.heroStatDot, { backgroundColor: '#3B82F6' }]} />
              <Text style={[styles.heroStatLabel, { color: mutedText }]}>
                {netFlow >= 0 ? 'Saved' : 'Over by'}
              </Text>
            </View>
            <Text
              style={[
                styles.heroStatValue,
                { color: netFlow < 0 ? '#E11D48' : primaryText },
              ]}
              numberOfLines={1}
            >
              ₹{formatINR(Math.abs(netFlow))}
            </Text>
          </View>
        </View>
      </View>

      {/* 2. Vibrant Side-by-Side Bento Cards */}
      <View style={styles.bentoRow}>
        {/* Left: Monthly Spent (Periwinkle Indigo) */}
        <Animated.View
          style={[styles.bentoFlex, { transform: [{ scale: bentoScaleLeft }] }]}
        >
          <TouchableOpacity
            activeOpacity={0.9}
            onPress={onPressSpent}
            onPressIn={() => handlePressIn(bentoScaleLeft)}
            onPressOut={() => handlePressOut(bentoScaleLeft)}
            style={[
              styles.bentoCard,
              isDark ? styles.bentoSpentDark : styles.bentoSpentLight,
            ]}
          >
            <View style={styles.bentoTopRow}>
              <Text
                style={[
                  styles.bentoTitle,
                  { color: isDark ? '#E0E7FF' : '#312E81' },
                ]}
              >
                Monthly{'\n'}Spent
              </Text>
              <View
                style={[
                  styles.bentoIconBadge,
                  {
                    backgroundColor: isDark
                      ? 'rgba(129, 140, 248, 0.16)'
                      : 'rgba(79, 70, 229, 0.12)',
                  },
                ]}
              >
                <AppIcon
                  name="ArrowUpRight"
                  size={16}
                  color={isDark ? '#A5B4FC' : '#4F46E5'}
                />
              </View>
            </View>
            <View style={styles.bentoBottom}>
              <Text
                style={[
                  styles.bentoMeta,
                  { color: isDark ? 'rgba(199, 210, 254, 0.7)' : '#4F46E5' },
                ]}
              >
                this month
              </Text>
              <Text
                style={[
                  styles.bentoAmount,
                  { color: isDark ? '#FFFFFF' : '#1E1B4B' },
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                ₹{formatINR(animatedExpenses)}
              </Text>
            </View>
          </TouchableOpacity>
        </Animated.View>

        {/* Right: Monthly Income & Savings */}
        <Animated.View
          style={[styles.bentoFlex, { transform: [{ scale: bentoScaleRight }] }]}
        >
          <TouchableOpacity
            activeOpacity={0.9}
            onPress={onPressIncome}
            onPressIn={() => handlePressIn(bentoScaleRight)}
            onPressOut={() => handlePressOut(bentoScaleRight)}
            style={[
              styles.bentoCard,
              isDark ? styles.bentoIncomeDark : styles.bentoIncomeLight,
            ]}
          >
            <View style={styles.bentoTopRow}>
              <Text
                style={[
                  styles.bentoTitle,
                  { color: isDark ? '#D1FAE5' : '#064E3B' },
                ]}
              >
                Monthly{'\n'}Income
              </Text>
              <View
                style={[
                  styles.bentoIconBadge,
                  {
                    backgroundColor: isDark
                      ? 'rgba(52, 211, 153, 0.16)'
                      : 'rgba(5, 150, 105, 0.12)',
                  },
                ]}
              >
                <AppIcon
                  name="Wallet"
                  size={16}
                  color={isDark ? '#6EE7B7' : '#059669'}
                />
              </View>
            </View>
            <View style={styles.bentoBottom}>
              <Text
                style={[
                  styles.bentoMeta,
                  { color: isDark ? 'rgba(167, 243, 208, 0.7)' : '#059669' },
                ]}
              >
                {income > 0 ? `${Math.max(0, savingsRatePercent)}% saved` : 'add income'}
              </Text>
              <Text
                style={[
                  styles.bentoAmount,
                  { color: isDark ? '#FFFFFF' : '#064E3B' },
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                ₹{formatINR(animatedIncome)}
              </Text>
            </View>
          </TouchableOpacity>
        </Animated.View>
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    marginBottom: 16,
    gap: 12,
  },
  heroCard: {
    borderRadius: 28,
    paddingTop: 20,
    paddingBottom: 18,
    paddingHorizontal: 20,
    overflow: 'hidden',
    position: 'relative',
    alignItems: 'center',
    borderWidth: 1,
    shadowColor: '#031D44',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.22,
    shadowRadius: 22,
    elevation: 7,
  },
  heroCardLight: {
    backgroundColor: '#F3F6FC',
    borderColor: '#DCE3F0',
    shadowColor: '#334155',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.1,
    shadowRadius: 20,
    elevation: 5,
  },
  heroCardDark: {
    backgroundColor: '#000000',
    borderColor: 'rgba(255, 255, 255, 0.09)',
  },
  heroTopRow: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 4,
    zIndex: 2,
  },
  heroLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 1.4,
    color: 'rgba(255, 255, 255, 0.65)',
    marginBottom: 2,
  },
  heroTotalValue: {
    fontSize: 22,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.4,
  },
  accountsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  accountsPillDark: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  accountsPillLight: {
    backgroundColor: '#FFFFFF',
    borderColor: '#DCE3F0',
  },
  accountsPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  ringWrap: {
    width: 216,
    height: 216,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  ringCenter: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  ringEyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 2,
  },
  ringEyebrow: {
    fontSize: 12.5,
    fontWeight: '700',
    letterSpacing: 0.2,
    color: '#FFFFFF',
  },
  ringAmount: {
    fontSize: 36,
    fontWeight: '800',
    letterSpacing: -1,
    color: '#FFFFFF',
  },
  ringSub: {
    fontSize: 12.5,
    fontWeight: '700',
    marginTop: 1,
  },
  ringPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  ringPillBtnDark: {
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  ringPillBtnLight: {
    backgroundColor: '#EEF2F9',
    borderColor: '#D8E0EE',
  },
  ringPillText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: 'rgba(255, 255, 255, 0.78)',
  },
  heroFooterDivider: {
    width: '100%',
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    marginTop: 10,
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
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  heroStatLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 2,
  },
  heroStatDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  heroStatLabel: {
    fontSize: 10.5,
    fontWeight: '600',
    color: 'rgba(255, 255, 255, 0.65)',
  },
  heroStatValue: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  bentoRow: {
    flexDirection: 'row',
    gap: 12,
  },
  bentoFlex: {
    flex: 1,
  },
  bentoCard: {
    borderRadius: 24,
    padding: 16,
    minHeight: 146,
    justifyContent: 'space-between',
    borderWidth: 1,
    shadowColor: '#334155',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 14,
    elevation: 3,
  },
  bentoSpentLight: {
    backgroundColor: '#EDEFFD',
    borderColor: '#D7DCFA',
  },
  bentoSpentDark: {
    backgroundColor: '#000000',
    borderColor: 'rgba(129, 140, 248, 0.25)',
    shadowOpacity: 0,
    elevation: 0,
  },
  bentoIncomeLight: {
    backgroundColor: '#E8F7F0',
    borderColor: '#C8EBDC',
  },
  bentoIncomeDark: {
    backgroundColor: '#000000',
    borderColor: 'rgba(52, 211, 153, 0.25)',
    shadowOpacity: 0,
    elevation: 0,
  },
  bentoTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  bentoTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#0F172A',
    lineHeight: 18,
  },
  bentoIconBadge: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: 'rgba(15, 23, 42, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bentoBottom: {
    marginTop: 18,
  },
  bentoMeta: {
    fontSize: 11.5,
    fontWeight: '600',
    color: 'rgba(15, 23, 42, 0.72)',
    marginBottom: 2,
  },
  bentoAmount: {
    fontSize: 22,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: -0.5,
  },
});
